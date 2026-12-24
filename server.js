'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { getDashboard } = require('./lib/handler');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function authToken() { return crypto.createHash('sha256').update(String(process.env.DASHBOARD_PASSWORD || '')).digest('hex'); }
function authorized(req) {
  const pw = process.env.DASHBOARD_PASSWORD;
  if (!pw) return true;
  const cookie = String(req.headers.cookie || '');
  if (cookie.split(';').some((c) => c.trim() === 'dash_auth=' + authToken())) return true;
  const header = req.headers.authorization || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme !== 'Basic' || !encoded) return false;
  const decoded = Buffer.from(encoded, 'base64').toString('utf8');
  return decoded.slice(decoded.indexOf(':') + 1) === pw;
}

function url0(req) { try { return new URL(req.url, 'http://localhost').pathname; } catch { return ''; } }
const server = http.createServer(async (req, res) => {
  if (url0(req) === '/api/login' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
    req.on('end', () => {
      let pw = '';
      try { pw = JSON.parse(body).password || ''; } catch {}
      if (!process.env.DASHBOARD_PASSWORD || pw === process.env.DASHBOARD_PASSWORD) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'dash_auth=' + authToken() + '; HttpOnly; Path=/; Max-Age=2592000; SameSite=Lax' });
        return res.end('{"ok":true}');
      }
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end('{"ok":false,"error":"Senha incorreta"}');
    });
    return;
  }
  if (url0(req).startsWith('/api/') && !authorized(req)) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    return res.end('{"error":"login"}');
  }
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/dashboard') {
    try {
      const data = await getDashboard(process.env, Number(url.searchParams.get('days')) || 30);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(data));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ error: e.message }));
    }
  }
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const full = path.join(PUBLIC, path.normalize(file));
  if (!full.startsWith(PUBLIC) || !fs.existsSync(full)) { res.writeHead(404); return res.end('Não encontrado'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
});

if (require.main === module) server.listen(PORT, () => console.log('Dashboard em http://localhost:' + PORT));
module.exports = server;
