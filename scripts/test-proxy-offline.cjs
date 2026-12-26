#!/usr/bin/env node
'use strict';

/**
 * Automated offline integration tests for ElNino Host:
 *  - Launches the real android-bridge.js + unmodified tools/host.js against a
 *    temporary copy of app/src/main/assets/elnino-host (using ephemeral ports).
 *  - Verifies RUNNING only after real sockets bind.
 *  - Verifies HTTP CONNECT tunneling preserves raw TLS handshake & SNI.
 *  - Verifies local offline serving of index.html, src/main.js (no GitHub URLs),
 *    elfldr.elf, and payloads/pldmgr_v0.6.6.elf (exact byte length, no gzip).
 *  - Verifies strict hostname/port allowlist (blocks spoofed hosts, non-443 ports,
 *    Sony domains, and arbitrary internet hosts).
 *  - Verifies abrupt client disconnect cleanup, DNS query/reply logging, and STOP.
 */

const assert = require('assert');
const { spawn } = require('child_process');
const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const https = require('https');
const net = require('net');
const os = require('os');
const path = require('path');
const tls = require('tls');

const projectArgIdx = process.argv.indexOf('--project-dir');
const projectDir = projectArgIdx !== -1 ? process.argv[projectArgIdx + 1] : 'ElNinoHost';
const srcAssets = path.resolve(projectDir, 'app/src/main/assets/elnino-host');

function getFreeTcpPort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

function getFreeUdpPort() {
  return new Promise((resolve, reject) => {
    const s = dgram.createSocket('udp4');
    s.bind(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

function sendConnect(proxyPort, target) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(proxyPort, '127.0.0.1', () => {
      socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
    });
    let buf = Buffer.alloc(0);
    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const sep = buf.indexOf('\r\n\r\n');
      if (sep !== -1) {
        socket.removeListener('data', onData);
        const header = buf.subarray(0, sep).toString('ascii');
        const statusLine = header.split('\r\n')[0];
        resolve({ socket, statusLine, header });
      }
    };
    socket.on('data', onData);
    socket.on('error', reject);
    socket.setTimeout(5000, () => {
      socket.destroy();
      reject(new Error(`Timeout waiting for CONNECT response for ${target}`));
    });
  });
}

function httpsGetOverTunnel(proxyPort, host, reqPath) {
  return sendConnect(proxyPort, `${host}:443`).then(({ socket, statusLine }) => {
    assert(
      statusLine.startsWith('HTTP/1.1 200'),
      `Expected 200 Connection Established for ${host}:443, got: ${statusLine}`
    );
    return new Promise((resolve, reject) => {
      const tlsSock = tls.connect(
        { socket, servername: host, rejectUnauthorized: false },
        () => {
          const peerCert = tlsSock.getPeerCertificate();
          const req = https.request(
            {
              createConnection: () => tlsSock,
              path: reqPath,
              method: 'GET',
              headers: { Host: host, Connection: 'close' },
            },
            (res) => {
              const chunks = [];
              res.on('data', (c) => chunks.push(c));
              res.on('end', () => {
                resolve({
                  statusCode: res.statusCode,
                  headers: res.headers,
                  body: Buffer.concat(chunks),
                  certSubject: peerCert && peerCert.subject && peerCert.subject.CN,
                  certSan: peerCert && peerCert.subjectaltname,
                  protocol: tlsSock.getProtocol(),
                });
              });
            }
          );
          req.on('error', reject);
          req.end();
        }
      );
      tlsSock.on('error', reject);
    });
  });
}

function plainHttpGetViaProxy(proxyPort, absoluteUrl) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: proxyPort,
        method: 'GET',
        path: absoluteUrl,
        headers: { Host: new URL(absoluteUrl).host, Connection: 'close' },
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve({ statusCode: res.statusCode, headers: res.headers }));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function sendDnsAQuery(dnsPort, domain) {
  return new Promise((resolve, reject) => {
    const labels = domain.split('.');
    const parts = [Buffer.from([0x12, 0x34, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])];
    for (const label of labels) {
      parts.push(Buffer.from([label.length]));
      parts.push(Buffer.from(label, 'ascii'));
    }
    parts.push(Buffer.from([0x00, 0x00, 0x01, 0x00, 0x01]));
    const packet = Buffer.concat(parts);
    const sock = dgram.createSocket('udp4');
    const timer = setTimeout(() => {
      sock.close();
      reject(new Error(`DNS query timeout for ${domain}`));
    }, 4000);
    sock.once('message', (msg) => {
      clearTimeout(timer);
      sock.close();
      const ancount = msg.readUInt16BE(6);
      const rcode = msg.readUInt16BE(2) & 0x0f;
      const ip = ancount > 0 ? [...msg.subarray(msg.length - 4)].join('.') : null;
      resolve({ rcode, ancount, ip, bytes: msg.length });
    });
    sock.send(packet, dnsPort, '127.0.0.1');
  });
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elnino-offline-test-'));
  fs.cpSync(srcAssets, tmpDir, { recursive: true });
  // Ensure CommonJS execution regardless of parent package.json.
  fs.writeFileSync(path.join(tmpDir, 'package.json'), '{"type":"commonjs"}\n');

  const httpPort = await getFreeTcpPort();
  const httpsPort = await getFreeTcpPort();
  const dnsPort = await getFreeUdpPort();
  const advertiseIp = '10.163.68.198';

  const ipcServer = net.createServer();
  let child = null;
  const events = [];

  try {
    await new Promise((resolve) => ipcServer.listen(0, '127.0.0.1', resolve));
    const ipcPort = ipcServer.address().port;

    let ipcSock = null;
    const waitReady = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('IPC ready timeout')), 10000);
      const running = new Set();
      ipcServer.on('connection', (sock) => {
        ipcSock = sock;
        let buffer = '';
        sock.setEncoding('utf8');
        sock.on('data', (chunk) => {
          buffer += chunk;
          let idx;
          while ((idx = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, idx).trim();
            buffer = buffer.slice(idx + 1);
            if (!line) continue;
            const ev = JSON.parse(line);
            events.push(ev);
            if (ev.type === 'ready') {
              sock.write(
                JSON.stringify({
                  cmd: 'start_all',
                  host: '127.0.0.1',
                  advertiseIp,
                  httpPort,
                  httpsPort,
                  dnsPort,
                  upstreamDns: '127.0.0.1',
                  entryFile: 'tools/host.js',
                }) + '\n'
              );
            } else if (ev.type === 'service' && ev.status === 'RUNNING') {
              running.add(ev.service);
              if (running.size === 3) {
                clearTimeout(timeout);
                resolve();
              }
            } else if (ev.type === 'service' && ev.status === 'ERROR') {
              clearTimeout(timeout);
              reject(new Error(`Service ${ev.service} error: ${ev.error}`));
            }
          }
        });
      });
    });

    child = spawn(
      process.execPath,
      [
        path.join(tmpDir, 'android-bridge.js'),
        `--ipc-port=${ipcPort}`,
        `--data-dir=${tmpDir}`,
        '--entry=tools/host.js',
      ],
      { stdio: 'pipe' }
    );

    await waitReady;
    console.log(`PASS: All 3 listeners bound (http=${httpPort}, https=${httpsPort}, dns=${dnsPort})`);

    // 1. Tunneled TLS + SNI + index.html (no GitHub Pages fallback)
    const indexResp = await httpsGetOverTunnel(httpPort, 'manuals.playstation.net', '/document/en/ps5/index.html');
    assert.strictEqual(indexResp.statusCode, 200);
    assert.strictEqual(indexResp.certSubject, 'manuals.playstation.net');
    assert(indexResp.certSan && indexResp.certSan.includes('DNS:manuals.playstation.net'));
    const indexText = indexResp.body.toString('utf8');
    assert(indexText.includes('ElNino'));
    assert(!indexText.includes('breadjs.github.io'), 'index.html still references breadjs.github.io');
    console.log(`PASS: TLS (${indexResp.protocol}) + SNI + index.html (${indexResp.body.length}B, no GitHub fallback)`);

    // 2. src/main.js contains no external GitHub payload URL
    const mainResp = await httpsGetOverTunnel(httpPort, 'manuals.playstation.net', '/document/en/ps5/src/main.js');
    assert.strictEqual(mainResp.statusCode, 200);
    const mainText = mainResp.body.toString('utf8');
    assert(!mainText.includes('raw.githubusercontent.com'), 'src/main.js still references raw.githubusercontent.com');
    assert(mainText.includes('payloads/pldmgr_v0.6.6.elf'), 'src/main.js missing local payload path');
    console.log('PASS: src/main.js loads payloads/pldmgr_v0.6.6.elf locally (no GitHub dependency)');

    // 3. Uncompressed local ELF payload checks
    const elfldrExpected = fs.statSync(path.join(srcAssets, 'elfldr.elf')).size;
    const elfldrResp = await httpsGetOverTunnel(httpPort, 'manuals.playstation.net', '/document/en/ps5/elfldr.elf');
    assert.strictEqual(elfldrResp.statusCode, 200);
    assert.strictEqual(elfldrResp.headers['content-type'], 'application/octet-stream');
    assert.strictEqual(elfldrResp.headers['content-encoding'], undefined);
    assert.strictEqual(elfldrResp.body.length, elfldrExpected);
    console.log(`PASS: elfldr.elf served uncompressed (${elfldrResp.body.length}B)`);

    const pldmgrExpected = fs.statSync(path.join(srcAssets, 'payloads/pldmgr_v0.6.6.elf')).size;
    const pldmgrResp = await httpsGetOverTunnel(httpPort, 'manuals.playstation.net', '/document/en/ps5/payloads/pldmgr_v0.6.6.elf');
    assert.strictEqual(pldmgrResp.statusCode, 200);
    assert.strictEqual(pldmgrResp.headers['content-type'], 'application/octet-stream');
    assert.strictEqual(pldmgrResp.headers['content-encoding'], undefined);
    assert.strictEqual(pldmgrResp.body.length, pldmgrExpected);
    console.log(`PASS: payloads/pldmgr_v0.6.6.elf served uncompressed (${pldmgrResp.body.length}B)`);

    // 4. Strict allowlist: reject spoofed hosts, non-443 ports, Sony domains, arbitrary internet hosts
    const spoofed = await sendConnect(httpPort, 'manuals.playstation.net.evil.example:443');
    assert(spoofed.statusLine.includes('502'), `Expected 502 for spoofed host, got ${spoofed.statusLine}`);
    spoofed.socket.destroy();

    const wrongPort = await sendConnect(httpPort, 'manuals.playstation.net:22');
    assert(wrongPort.statusLine.includes('403'), `Expected 403 for non-443 Sony port, got ${wrongPort.statusLine}`);
    wrongPort.socket.destroy();

    const blockedSony = await sendConnect(httpPort, 'update.playstation.net:443');
    assert(blockedSony.statusLine.includes('403'), `Expected 403 for Sony domain, got ${blockedSony.statusLine}`);
    blockedSony.socket.destroy();

    const arbitrary = await sendConnect(httpPort, 'example.com:443');
    assert(arbitrary.statusLine.includes('502'), `Expected 502 for arbitrary internet host, got ${arbitrary.statusLine}`);
    arbitrary.socket.destroy();
    console.log('PASS: Proxy rejected spoofed host (502), non-443 port (403), Sony host (403), and internet host (502)');

    // 5. Plain HTTP redirect for manuals.playstation.net
    const redir = await plainHttpGetViaProxy(httpPort, 'http://manuals.playstation.net/document/en/ps5/index.html');
    assert.strictEqual(redir.statusCode, 302);
    assert.strictEqual(redir.headers.location, 'https://manuals.playstation.net/document/en/ps5/index.html');
    console.log('PASS: Plain HTTP GET redirected to https://manuals.playstation.net/document/en/ps5/index.html');

    // 6. Abrupt client disconnect leaves proxy healthy
    const abrupt = await sendConnect(httpPort, 'manuals.playstation.net:443');
    abrupt.socket.destroy();
    const afterDisconnect = await httpsGetOverTunnel(httpPort, 'manuals.playstation.net', '/document/en/ps5/styles.css');
    assert.strictEqual(afterDisconnect.statusCode, 200);
    console.log('PASS: Proxy recovered cleanly after abrupt client disconnect');

    // 7. DNS query + reply logging
    const dnsAns = await sendDnsAQuery(dnsPort, 'manuals.playstation.net');
    assert.strictEqual(dnsAns.rcode, 0);
    assert.strictEqual(dnsAns.ip, advertiseIp);
    const hasReplyLog = events.some((ev) => ev.type === 'log' && ev.message.includes('DNS reply sent'));
    assert(hasReplyLog, 'Expected DNS reply sent log event');
    console.log(`PASS: DNS query/reply verified (manuals.playstation.net -> ${dnsAns.ip})`);

    // 8. Clean STOP
    const waitStopped = new Promise((resolve, reject) => {
      const stopped = new Set();
      const t = setTimeout(() => reject(new Error('STOP timeout')), 5000);
      const check = () => {
        for (const ev of events) {
          if (ev.type === 'service' && ev.status === 'STOPPED') stopped.add(ev.service);
        }
        if (stopped.size === 3) {
          clearTimeout(t);
          clearInterval(iv);
          resolve();
        }
      };
      const iv = setInterval(check, 50);
    });
    ipcSock.write(JSON.stringify({ cmd: 'stop_all' }) + '\n');
    await waitStopped;
    console.log('PASS: All 3 services stopped cleanly');
    console.log('ALL OFFLINE PROXY, TLS, PAYLOAD & DNS TESTS PASSED (loopback only — NOT tested on PS5).');
  } finally {
    if (child && !child.killed) {
      try { child.kill(); } catch (_) {}
    }
    try { ipcServer.close(); } catch (_) {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
