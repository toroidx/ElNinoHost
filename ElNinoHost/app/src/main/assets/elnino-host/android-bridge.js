'use strict';

/**
 * ElNino Host Android Bridge (IPC controller for embedded Node.js)
 *
 * Launches the ORIGINAL, UNMODIFIED ElNino server (default: tools/host.js)
 * inside embedded ARM64 Node.js and reports REAL listener bind/error/stop
 * events back to Android Kotlin over loopback IPC.
 *
 * Guarantees:
 *  - Never modifies tools/host.js, DNS response logic, certs, or payloads.
 *  - Reports RUNNING only after the underlying https.Server / dgram.Socket
 *    actually emits its 'listening' event.
 *  - Reports UNSUPPORTED for HTTP when the CLI script (tools/host.js) only
 *    runs HTTPS + UDP DNS.
 *  - Observes created handles so STOP cleanly closes sockets and keeps the
 *    Node.js isolate alive for subsequent START calls.
 *  - Intercepts process.exit during script boot so bind errors (e.g. EACCES
 *    on ports 53/443) report ERROR instead of killing the V8 isolate.
 */

const dgram = require('dgram');
const fs = require('fs');
const https = require('https');
const net = require('net');
const path = require('path');

function parseArgs(argv) {
  const out = {};
  for (const arg of argv.slice(2)) {
    if (!arg.startsWith('--')) continue;
    const idx = arg.indexOf('=');
    if (idx === -1) out[arg.slice(2)] = 'true';
    else out[arg.slice(2, idx)] = arg.slice(idx + 1);
  }
  return out;
}

const args = parseArgs(process.argv);
const ipcPort = Number(args['ipc-port'] || 0);
const dataDir = path.resolve(args['data-dir'] || __dirname);
const defaultEntry = args['entry'] || 'tools/host.js';

let ipcSocket = null;
let activeHandles = { https: null, dns: null };
let activeScriptPath = null;
let hostStarting = false;
let currentMode = 'elnino';
let hookInstalled = false;
let origCreateServer = https.createServer.bind(https);
let origCreateSocket = dgram.createSocket.bind(dgram);
let origExit = process.exit.bind(process);

function sendEvent(obj) {
  if (!ipcSocket || ipcSocket.destroyed) return;
  try {
    ipcSocket.write(JSON.stringify(obj) + '\n');
  } catch (_) {
    // Ignore broken pipe; Kotlin handles IPC disconnect.
  }
}

function log(level, source, message) {
  sendEvent({ type: 'log', level, source, message: String(message) });
}

function setServiceState(service, status, extra = {}) {
  sendEvent({ type: 'service', service, status, ...extra });
}

function reportClient(remoteAddress, protocol, reqPath, userAgent) {
  sendEvent({
    type: 'client',
    remoteAddress: remoteAddress || 'unknown',
    protocol,
    path: reqPath || '/',
    userAgent: userAgent || '',
    isSelfTest: false,
  });
}

function normalizeEntry(raw) {
  return String(raw || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '');
}

function resolveEntryPath(rawEntry) {
  const clean = normalizeEntry(rawEntry || defaultEntry);
  if (!clean) {
    return { ok: false, error: 'No entry file configured (expected tools/host.js).' };
  }
  if (clean.includes('..')) {
    return { ok: false, error: `Invalid entry path '${clean}': '..' is not permitted.` };
  }
  const resolvedRoot = path.resolve(dataDir);
  const full = path.resolve(dataDir, clean);
  if (!full.startsWith(resolvedRoot + path.sep)) {
    return { ok: false, error: `Entry path '${clean}' escapes elnino-host directory.` };
  }
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    return { ok: false, error: `Original ElNino entry file not found: elnino-host/${clean}` };
  }
  return { ok: true, clean, full };
}

function formatBindError(serviceLabel, port, err) {
  const code = err && err.code ? err.code : 'ERR';
  const msg = err && err.message ? err.message : String(err);
  if (code === 'EACCES' && port < 1024) {
    return `${serviceLabel} port ${port} blocked by Android (EACCES). Stock unrooted Android forbids ports < 1024.`;
  }
  if (code === 'EADDRINUSE' && port === 53) {
    return `DNS port 53 already in use (EADDRINUSE) by Android hotspot dnsmasq.`;
  }
  return `${serviceLabel} bind failed on port ${port}: ${code} (${msg})`;
}

function closeHandle(kind) {
  const handle = activeHandles[kind];
  activeHandles[kind] = null;
  if (!handle) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const timer = setTimeout(finish, 1500);
    try {
      handle.close(() => {
        clearTimeout(timer);
        finish();
      });
    } catch (_) {
      clearTimeout(timer);
      finish();
    }
  });
}

function installObservers() {
  if (hookInstalled) return;
  hookInstalled = true;

  https.createServer = function observedCreateServer(...createArgs) {
    const server = origCreateServer(...createArgs);
    if (hostStarting) {
      activeHandles.https = server;
      server.on('listening', () => {
        const addr = server.address();
        const bound = addr && typeof addr === 'object' ? `${addr.address}:${addr.port}` : String(addr || '');
        log('info', 'ElNino', `HTTPS listening on ${bound}`);
        setServiceState('https', 'RUNNING', { bound });
      });
      server.on('error', (err) => {
        const port = err && typeof err.port === 'number' ? err.port : (server._elninoPort || 0);
        const text = formatBindError('HTTPS', port, err);
        log('error', 'ElNino', text);
        setServiceState('https', 'ERROR', { error: text });
      });
      server.on('request', (req) => {
        reportClient(
          req.socket && req.socket.remoteAddress,
          'HTTPS',
          req.url || '/',
          req.headers && req.headers['user-agent']
        );
      });
      server.on('close', () => {
        if (activeHandles.https === server) {
          activeHandles.https = null;
        }
        setServiceState('https', 'STOPPED');
      });
    }
    return server;
  };

  dgram.createSocket = function observedCreateSocket(...sockArgs) {
    const socket = origCreateSocket(...sockArgs);
    if (hostStarting) {
      // Only treat the first bound UDP socket created during host startup as the DNS server
      // (ignore ephemeral forwarding sockets opened later inside forward()).
      if (!activeHandles.dns) {
        activeHandles.dns = socket;
        socket.on('listening', () => {
          let bound = '';
          try {
            const addr = socket.address();
            bound = `${addr.address}:${addr.port}`;
          } catch (_) {}
          log('info', 'ElNino', `DNS UDP listening on ${bound}`);
          setServiceState('dns', 'RUNNING', { bound });
        });
        socket.on('error', (err) => {
          const port = err && typeof err.port === 'number' ? err.port : (socket._elninoPort || 0);
          const text = formatBindError('DNS', port, err);
          log('error', 'ElNino', text);
          setServiceState('dns', 'ERROR', { error: text });
          if (activeHandles.dns === socket) activeHandles.dns = null;
        });
        socket.on('message', (_msg, rinfo) => {
          reportClient(rinfo && rinfo.address, 'DNS', 'udp-query', '');
        });
        socket.on('close', () => {
          if (activeHandles.dns === socket) {
            activeHandles.dns = null;
          }
          setServiceState('dns', 'STOPPED');
        });
      }
    }
    return socket;
  };
}

async function stopAllServices() {
  hostStarting = false;
  setServiceState('https', activeHandles.https ? 'STOPPING' : 'STOPPED');
  setServiceState('dns', activeHandles.dns ? 'STOPPING' : 'STOPPED');
  await Promise.all([closeHandle('https'), closeHandle('dns')]);
  setServiceState('http', 'STOPPED');
  setServiceState('https', 'STOPPED');
  setServiceState('dns', 'STOPPED');
  log('info', 'Bridge', 'All ElNino services stopped.');
}

async function startElNinoHost(cmd) {
  // Close any previous handles first so repeated START taps restart cleanly.
  if (activeHandles.https || activeHandles.dns) {
    await stopAllServices();
  }

  const entry = resolveEntryPath(cmd.entryFile || defaultEntry);
  if (!entry.ok) {
    log('error', 'Bridge', entry.error);
    setServiceState('http', 'ERROR', { error: entry.error });
    setServiceState('https', 'ERROR', { error: entry.error });
    setServiceState('dns', 'ERROR', { error: entry.error });
    return;
  }

  const bindHost = cmd.host || '0.0.0.0';
  const advertiseIp = (cmd.advertiseIp && cmd.advertiseIp.trim()) ? cmd.advertiseIp.trim() : '192.168.43.1';
  const httpsPort = Number(cmd.httpsPort || 8443);
  const dnsPort = Number(cmd.dnsPort || 8053);
  // Default to loopback so unknown DNS queries fail fast offline instead of stalling 3s on a hardcoded router IP.
  const upstreamDns = (cmd.upstreamDns && cmd.upstreamDns.trim()) ? cmd.upstreamDns.trim() : '127.0.0.1';

  const requiredFiles = [
    'index.html',
    'styles.css',
    'project-logo.png',
    'certs/localhost.pem',
    'elfldr.elf',
    'payloads/pldmgr_v0.6.6.elf',
    'src/main.js',
    'src/core.js',
    'src/userland.js',
    'src/firmware/supported.js',
    'src/firmware/impl.js',
  ];
  const missingFiles = requiredFiles.filter((rel) => {
    const p = path.join(dataDir, rel);
    try {
      const st = fs.statSync(p);
      return !st.isFile() || st.size <= 0;
    } catch (_) {
      return true;
    }
  });
  if (missingFiles.length > 0) {
    const err = `Offline ElNino bundle incomplete; missing: ${missingFiles.join(', ')}`;
    log('error', 'Bridge', err);
    setServiceState('https', 'ERROR', { error: err });
    setServiceState('dns', 'ERROR', { error: err });
    return;
  }

  // Prefer the original bundled combined PEM (certs/localhost.pem) verbatim.
  const originalPem = path.join(dataDir, 'certs', 'localhost.pem');
  const certPath = fs.existsSync(originalPem)
    ? originalPem
    : (cmd.certPath && fs.existsSync(cmd.certPath) ? cmd.certPath : originalPem);

  if (!fs.existsSync(certPath)) {
    const err = `TLS certificate missing: ${certPath}`;
    log('error', 'Bridge', err);
    setServiceState('https', 'ERROR', { error: err });
    setServiceState('dns', 'ERROR', { error: err });
    return;
  }

  // tools/host.js passes certPath for both `cert` and `key`; verify both PEM blocks exist.
  const pemContent = fs.readFileSync(certPath, 'utf8');
  if (!/-----BEGIN CERTIFICATE-----/.test(pemContent) || !/-----BEGIN (?:[A-Z ]+)?PRIVATE KEY-----/.test(pemContent)) {
    const err = `TLS PEM at ${certPath} must contain both CERTIFICATE and PRIVATE KEY blocks for tools/host.js.`;
    log('error', 'Bridge', err);
    setServiceState('https', 'ERROR', { error: err });
    setServiceState('dns', 'ERROR', { error: err });
    return;
  }

  if (!cmd.advertiseIp || !cmd.advertiseIp.trim()) {
    log('warn', 'Bridge', `No hotspot IP detected yet; advertising fallback ${advertiseIp}. Turn on Personal Hotspot and restart.`);
  }

  // tools/host.js only serves HTTPS and UDP DNS — never fake HTTP RUNNING.
  setServiceState('http', 'UNSUPPORTED', {
    error: 'tools/host.js serves HTTPS + DNS only (no plain HTTP listener).',
  });
  setServiceState('https', 'STARTING');
  setServiceState('dns', 'STARTING');

  installObservers();

  const savedArgv = process.argv.slice();
  const savedCwd = process.cwd();
  const hostArgs = [
    'node',
    entry.full,
    '--root', dataDir,
    '--ip', advertiseIp,
    '--bind', bindHost,
    '--port', String(httpsPort),
    '--dns-port', String(dnsPort),
    '--upstream', upstreamDns,
    '--cert', certPath,
  ];

  // Clear require cache so STOP -> START cleanly re-initializes unmodified tools/host.js.
  try {
    delete require.cache[require.resolve(entry.full)];
  } catch (_) {}

  activeScriptPath = entry.full;
  hostStarting = true;

  // Temporarily intercept process.exit so bind errors inside tools/host.js
  // report real ERROR status over IPC without terminating the V8 isolate.
  process.exit = function guardedExit(code) {
    const msg = `ElNino host called process.exit(${code ?? 0}).`;
    log('error', 'ElNino', msg);
    hostStarting = false;
    closeHandle('https').catch(() => {});
    closeHandle('dns').catch(() => {});
    if (code && code !== 0) {
      setServiceState('https', 'ERROR', { error: msg });
      setServiceState('dns', 'ERROR', { error: msg });
    }
    throw Object.assign(new Error(msg), { __elninoInterceptedExit: true });
  };

  try {
    process.chdir(dataDir);
    process.argv = hostArgs;
    log('info', 'Bridge', `Launching original ${entry.clean} (ip=${advertiseIp}, bind=${bindHost}, https=${httpsPort}, dns=${dnsPort})`);
    require(entry.full);
    // Attach target ports for clearer error formatting if bind fails asynchronously.
    if (activeHandles.https) activeHandles.https._elninoPort = httpsPort;
    if (activeHandles.dns) activeHandles.dns._elninoPort = dnsPort;
  } catch (err) {
    if (!err || !err.__elninoInterceptedExit) {
      const msg = `Failed loading ${entry.clean}: ${err && err.message ? err.message : String(err)}`;
      log('error', 'Bridge', msg);
      setServiceState('https', 'ERROR', { error: msg });
      setServiceState('dns', 'ERROR', { error: msg });
    }
  } finally {
    process.exit = origExit;
    process.argv = savedArgv;
    try { process.chdir(savedCwd); } catch (_) {}
    // Allow asynchronous 'listening'/'error' handlers for the created sockets to fire cleanly.
    setTimeout(() => {
      if (activeScriptPath === entry.full) {
        hostStarting = false;
      }
    }, 50);
  }
}

async function handleCommand(rawLine) {
  let cmd;
  try {
    cmd = JSON.parse(rawLine);
  } catch (err) {
    log('error', 'IPC', `Invalid JSON command: ${err.message}`);
    return;
  }

  switch (cmd.cmd) {
    case 'start_all':
    case 'start_https':
    case 'start_dns':
      await startElNinoHost(cmd);
      break;
    case 'start_http':
      setServiceState('http', 'UNSUPPORTED', {
        error: 'tools/host.js serves HTTPS + DNS only (no plain HTTP listener).',
      });
      break;
    case 'stop_all':
    case 'stop_https':
    case 'stop_dns':
      await stopAllServices();
      break;
    case 'stop_http':
      setServiceState('http', 'STOPPED');
      break;
    case 'ping':
      sendEvent({ type: 'pong', ts: Date.now() });
      break;
    default:
      log('warn', 'IPC', `Unknown command: ${cmd.cmd}`);
  }
}

function connectIpc() {
  if (!ipcPort) {
    console.error('[android-bridge] Missing --ipc-port argument.');
    return;
  }
  ipcSocket = net.createConnection({ host: '127.0.0.1', port: ipcPort }, () => {
    sendEvent({
      type: 'ready',
      nodeVersion: process.version,
      arch: process.arch,
      mode: currentMode,
      dataDir,
    });
  });

  let buffer = '';
  ipcSocket.setEncoding('utf8');
  ipcSocket.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line) {
        handleCommand(line).catch((err) => {
          log('error', 'Bridge', `Command error: ${err.message}`);
        });
      }
    }
  });

  ipcSocket.on('error', (err) => {
    console.error('[android-bridge] IPC error:', err.message);
  });

  ipcSocket.on('close', () => {
    stopAllServices().catch(() => {});
  });
}

process.on('uncaughtException', (err) => {
  if (err && err.__elninoInterceptedExit) return;
  log('error', 'Node', `uncaughtException: ${err && err.stack ? err.stack : String(err)}`);
});

process.on('unhandledRejection', (reason) => {
  log('error', 'Node', `unhandledRejection: ${reason && reason.stack ? reason.stack : String(reason)}`);
});

connectIpc();
