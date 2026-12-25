'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createDemoServer } = require('./demo-server');

const STATIC = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/dashboard.css', ['dashboard.css', 'text/css; charset=utf-8']],
  ['/session-analytics.js', ['session-analytics.js', 'text/javascript; charset=utf-8']],
  ['/analytics-panel.js', ['analytics-panel.js', 'text/javascript; charset=utf-8']],
  ['/dashboard.js', ['dashboard.js', 'text/javascript; charset=utf-8']],
  ['/navigation.js', ['navigation.js', 'text/javascript; charset=utf-8']],
  ['/wake-listener.js', ['wake-listener.js', 'text/javascript; charset=utf-8']],
  ['/pcm-worklet.js', ['pcm-worklet.js', 'text/javascript; charset=utf-8']],
  ['/alert-policy.js', ['alert-policy.js', 'text/javascript; charset=utf-8']],
  ['/vehicle-mesh.js', ['vehicle-mesh.js', 'text/javascript; charset=utf-8']],
  ['/digital-twin.js', ['digital-twin.js', 'text/javascript; charset=utf-8']],
  ['/evidence-fusion.js', ['evidence-fusion.js', 'text/javascript; charset=utf-8']],
  ['/orientation-monitor.js', ['orientation-monitor.js', 'text/javascript; charset=utf-8']],
  ['/feature-lab.js', ['feature-lab.js', 'text/javascript; charset=utf-8']],
  ['/radar-3d.js', ['radar-3d.js', 'text/javascript; charset=utf-8']],
  ['/warning.wav', ['warning.wav', 'audio/wav']],
]);
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const session = new RegExp('^/monitor/sessions/' + UUID + '$');
const frame = new RegExp('^/monitor/sessions/' + UUID + '/frame$');

function route(method, rawUrl) {
  const url = new URL(rawUrl, 'http://127.0.0.1');
  const prefix = url.pathname.startsWith('/api/fatigue/') ? '/api/fatigue' :
    url.pathname.startsWith('/api/voice/') ? '/api/voice' :
    url.pathname.startsWith('/api/features/') ? '/api/features' : null;
  if (!prefix) return null;
  const endpoint = url.pathname.slice(prefix.length);
  let limit = 0;
  if (prefix === '/api/fatigue') {
    if (method === 'GET' && (endpoint === '/health' || session.test(endpoint))) {}
    else if (method === 'POST' && endpoint === '/monitor/sessions') limit = 4096;
    else if (method === 'POST' && frame.test(endpoint)) {
      if (url.searchParams.size !== 1 || !/^[1-9][0-9]{0,8}$/.test(url.searchParams.get('sequence') || '')) return null;
      limit = 9 * 1024 * 1024;
    } else if (method === 'DELETE' && session.test(endpoint)) {}
    else return null;
  } else if(prefix === '/api/features') {
    if(method === 'GET' && endpoint === '/health') {}
    else if(method === 'POST' && endpoint === '/observe') limit=512*1024;
    else return null;
  } else {
    if (method === 'GET' && ['/health','/commands'].includes(endpoint)) {}
    else if (method === 'POST' && endpoint === '/predict') limit = 4096;
    else if (method === 'POST' && ['/audio','/transcribe'].includes(endpoint)) limit = 4 * 1024 * 1024;
    else return null;
  }
  if (!frame.test(endpoint) && url.search) return null;
  return { service: prefix === '/api/fatigue' ? 'fatigue' : prefix === '/api/features' ? 'features' : 'voice', endpoint: endpoint + url.search, limit };
}

function headers(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
}
function json(res, status, detail) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ detail }));
}
function createDashboardServer({ fatiguePort = 8001, voicePort = 8002, featuresPort = 8003 } = {}) {
  let demo;
  const allowed = req => {
    const host = req.headers.host;
    const port = demo?.server.address()?.port;
    if (!port || !(host === '127.0.0.1:' + port || host === 'localhost:' + port)) return false;
    const origin = req.headers.origin;
    if (origin && origin !== 'http://' + host) return false;
    return req.headers['sec-fetch-site'] !== 'cross-site';
  };
  function handler(req, res) {
    headers(res);
    if (req.method === 'GET' && STATIC.has(req.url)) {
      const [file, type] = STATIC.get(req.url);
      res.writeHead(200, { 'Content-Type': type });
      const stream = fs.createReadStream(path.join(__dirname, 'dashboard', file));
      stream.on('error', () => res.destroy());
      return stream.pipe(res);
    }
    let target;
    try { target = route(req.method, req.url); } catch { return json(res, 400, 'Invalid URL'); }
    if (!target) return json(res, 404, 'Unknown dashboard route');
    const declared = req.headers['content-length'];
    if (declared && (!/^\d+$/.test(declared) || Number(declared) > target.limit)) {
      req.resume(); return json(res, 413, 'Request too large');
    }
    if (req.method === 'POST') {
      const type = req.headers['content-type'] || '';
      const upload = frame.test(target.endpoint.split('?')[0]) || ['/audio','/transcribe'].includes(target.endpoint);
      if (target.service==='features' ? type!=='image/jpeg' : upload ? !type.startsWith('multipart/form-data;') : !type.startsWith('application/json')) {
        req.resume(); return json(res, 415, 'Unexpected request content type');
      }
    }
    let bytes = 0, chunks = [], rejected = false;
    req.on('error', () => { rejected = true; chunks = []; });
    req.on('data', chunk => {
      if (rejected) return;
      bytes += chunk.length;
      if (bytes > target.limit) {
        rejected = true; chunks = [];
        json(res, 413, 'Request too large');
      } else chunks.push(chunk);
    });
    req.on('end', () => {
      if (rejected || res.destroyed) return;
      const body = Buffer.concat(chunks);
      const upstream = http.request({
        hostname: '127.0.0.1', port: target.service === 'fatigue' ? fatiguePort : target.service === 'features' ? featuresPort : voicePort,
        method: req.method, path: target.endpoint,
        headers: { ...(req.headers['content-type'] ? {'Content-Type': req.headers['content-type']} : {}),
          'Content-Length': body.length },
      }, response => {
        // Both local inference APIs return JSON. Avoid reflecting upstream headers.
        res.writeHead(response.statusCode || 502, {'Content-Type':'application/json; charset=utf-8'});
        let size = 0;
        response.on('data', chunk => { size += chunk.length; if (size > 2*1024*1024) { response.destroy(); res.destroy(); } });
        response.on('error', () => res.destroy());
        response.pipe(res);
      });
      upstream.setTimeout(['/audio','/transcribe'].includes(target.endpoint) ? 240000 : target.service==='features' ? 5000 : 60000, () => {
        json(res, 504, 'Local service timed out'); upstream.destroy();
      });
      upstream.on('error', () => json(res, 503, 'Local ' + target.service + ' service unavailable'));
      res.on('close', () => { if (!res.writableEnded) upstream.destroy(); });
      upstream.end(body);
    });
  }
  demo = createDemoServer({ requestHandler: handler, requestAllowed: allowed,
    allowedOrigins: origin => {
      const port=demo?.server.address()?.port;
      return !!port && (origin==='http://127.0.0.1:'+port || origin==='http://localhost:'+port);
    } });
  // Local browser requests with a matching host/origin are permitted; remote
  // sites and unexpected Host headers are rejected by the request guard.
  return demo;
}
if (require.main === module) {
  const dashboard = createDashboardServer();
  dashboard.start(5173).then(() => console.log('DriveSense dashboard: http://127.0.0.1:5173'))
    .catch(error => { console.error('Dashboard could not start:', error.message); process.exitCode = 1; });
  for (const s of ['SIGINT','SIGTERM']) process.once(s, () => dashboard.close());
}
module.exports = { createDashboardServer, route };
