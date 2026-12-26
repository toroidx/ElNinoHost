'use strict';

const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const https = require('https');

let httpServer = null;
let httpsServer = null;
let dnsSocket = null;

function handleWebRequest(protocol, host, port, req, res, onClient, onLog) {
  const remoteIp = req.socket.remoteAddress || 'unknown';
  const ua = req.headers['user-agent'] || '';
  onClient(remoteIp, protocol, req.url || '/', ua, true);
  onLog('info', protocol + '-SELF-TEST', `${remoteIp} ${req.method} ${req.url}`);

  if (req.url === '/health') {
    const payload = JSON.stringify({
      ok: true,
      mode: 'bridge-selftest',
      isOriginalElNino: false,
      protocol,
      nodeVersion: process.version,
      arch: process.arch,
      bound: `${host}:${port}`,
      remoteAddress: remoteIp,
      timestamp: new Date().toISOString()
    });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(payload);
    return;
  }

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SELF-TEST MODE — Not Original ElNino</title></head>
<body style="font-family:system-ui;background:#090b0e;color:#e8ecf2;padding:2rem;line-height:1.5">
  <p style="color:#f59e0b;font-weight:600;margin:0 0 0.5rem">SELF-TEST MODE — NOT ORIGINAL ELNINO</p>
  <h1 style="margin:0 0 0.75rem">Embedded Node.js Diagnostic Server</h1>
  <p style="color:#939cad">Protocol: <strong>${protocol}</strong> · Bound: <code>${host}:${port}</code> · Node: <code>${process.version} (${process.arch})</code></p>
  <p style="color:#939cad">Remote IP observed by phone: <code>${remoteIp}</code></p>
  <p style="color:#939cad">This response confirms embedded Node.js networking only. It does NOT prove the original ElNino server works.</p>
  <p><a href="/health" style="color:#60a5fa">Inspect /health JSON</a></p>
</body>
</html>`;
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function startHttp({ host, port, onClient, onLog, onState }) {
  try {
    if (httpServer) { httpServer.close(); httpServer = null; }
    httpServer = http.createServer((req, res) => handleWebRequest('HTTP', host, port, req, res, onClient, onLog));
    httpServer.on('error', (err) => {
      const msg = `${err.code || 'ERROR'}: ${err.message}`;
      onLog('error', 'HTTP-SELF-TEST', msg);
      onState('http', 'ERROR', { error: msg });
    });
    httpServer.listen(port, host, () => {
      const bound = `${host}:${port} (SELF-TEST)`;
      onLog('info', 'HTTP-SELF-TEST', 'Listening on http://' + bound);
      onState('http', 'RUNNING', { bound });
    });
  } catch (err) {
    onLog('error', 'HTTP-SELF-TEST', err.message);
    onState('http', 'ERROR', { error: err.message });
  }
}

function stopHttp(onState, onLog) {
  if (!httpServer) { onState('http', 'STOPPED'); return; }
  const srv = httpServer;
  httpServer = null;
  srv.close(() => {
    onLog('info', 'HTTP-SELF-TEST', 'Stopped cleanly.');
    onState('http', 'STOPPED');
  });
}

function startHttps({ host, port, certPath, keyPath, onClient, onLog, onState }) {
  try {
    if (httpsServer) { httpsServer.close(); httpsServer = null; }
    const options = { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
    httpsServer = https.createServer(options, (req, res) => handleWebRequest('HTTPS', host, port, req, res, onClient, onLog));
    httpsServer.on('error', (err) => {
      const msg = `${err.code || 'ERROR'}: ${err.message}`;
      onLog('error', 'HTTPS-SELF-TEST', msg);
      onState('https', 'ERROR', { error: msg });
    });
    httpsServer.listen(port, host, () => {
      const bound = `${host}:${port} (SELF-TEST)`;
      onLog('info', 'HTTPS-SELF-TEST', 'Listening on https://' + bound);
      onState('https', 'RUNNING', { bound });
    });
  } catch (err) {
    onLog('error', 'HTTPS-SELF-TEST', err.message);
    onState('https', 'ERROR', { error: err.message });
  }
}

function stopHttps(onState, onLog) {
  if (!httpsServer) { onState('https', 'STOPPED'); return; }
  const srv = httpsServer;
  httpsServer = null;
  srv.close(() => {
    onLog('info', 'HTTPS-SELF-TEST', 'Stopped cleanly.');
    onState('https', 'STOPPED');
  });
}

function startDns({ host, port, onClient, onLog, onState }) {
  try {
    if (dnsSocket) { dnsSocket.close(); dnsSocket = null; }
    dnsSocket = dgram.createSocket('udp4');
    dnsSocket.on('error', (err) => {
      const msg = `${err.code || 'ERROR'}: ${err.message}`;
      onLog('error', 'DNS-SELF-TEST', msg);
      onState('dns', 'ERROR', { error: msg });
    });
    dnsSocket.on('message', (msg, rinfo) => {
      onClient(rinfo.address, 'DNS', 'UDP/' + msg.length + 'B', '', true);
      onLog('info', 'DNS-SELF-TEST', `Received ${msg.length}B UDP packet from ${rinfo.address}:${rinfo.port}`);
      // Always returns SERVFAIL in self-test so we never fabricate DNS answers.
      if (msg.length >= 12) {
        const resp = Buffer.from(msg);
        resp[2] = (msg[2] | 0x80) & 0xff;
        resp[3] = 0x82;
        dnsSocket.send(resp, rinfo.port, rinfo.address);
      }
    });
    dnsSocket.bind(port, host, () => {
      const bound = `${host}:${port} (UDP SELF-TEST)`;
      onLog('info', 'DNS-SELF-TEST', 'Bound UDP socket on ' + bound);
      onState('dns', 'RUNNING', { bound });
    });
  } catch (err) {
    onLog('error', 'DNS-SELF-TEST', err.message);
    onState('dns', 'ERROR', { error: err.message });
  }
}

function stopDns(onState, onLog) {
  if (!dnsSocket) { onState('dns', 'STOPPED'); return; }
  const sock = dnsSocket;
  dnsSocket = null;
  sock.close(() => {
    onLog('info', 'DNS-SELF-TEST', 'Stopped cleanly.');
    onState('dns', 'STOPPED');
  });
}

module.exports = { startHttp, stopHttp, startHttps, stopHttps, startDns, stopDns };
