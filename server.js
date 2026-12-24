'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { getDashboard } = require('./lib/handler');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function authorized(req) {
  const pw = process.env.DASHBOARD_PASSWORD;
  if (!pw) return true;
  const header = req.headers.authorization || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme !== 'Basic' || !encoded) return false;
  const decoded = Buffer.from(encoded, 'base64').toString('utf8');
  return decoded.slice(decoded.indexOf(':') + 1) === pw;
}

function url0(req) { try { return new URL(req.url, 'http://localhost').pathname; } catch { return ''; } }
const server = http.createServer(async (req, res) => {
  if (url0(req) !== '/privacidade.html' && !authorized(req)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Dashboard"' });
    return res.end('Senha necessária');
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
