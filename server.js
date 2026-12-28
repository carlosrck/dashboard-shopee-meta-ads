'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { getDashboard } = require('./lib/handler');
const { fetchSpyAds } = require('./lib/spy');
const { fetchTopOffers, generateShortLink, resolveOriginUrl } = require('./lib/shopee');
const push = require('./lib/push');
const { subIdList } = require('./lib/subid');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml' };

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
  if (url0(req) === '/api/campaigns' && req.method === 'POST') {
    if (!authorized(req)) { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end('{"error":"login"}'); }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 20000) req.destroy(); });
    req.on('end', async () => {
      try {
        const { link, name, subId1, subId2, itemId } = JSON.parse(body);
        const clean = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const s1 = clean(subId1) || ('dash' + Date.now().toString(36)); const s2 = clean(subId2) || 'instagram';
        if (!link) throw new Error('Cole o link da Shopee');
        // Link rastreável nasce na API da Shopee (generateShortLink), com os
        // 5 Sub IDs embutidos. Colar utm_content em link curto não marca.
        const resolved = await resolveOriginUrl(link).catch(() => null);
        if (!resolved) throw new Error('Não consegui identificar o produto desse link. Cole o link da página do produto na Shopee.');
        const generated = await generateShortLink(resolved.originUrl, subIdList([s1, s2]), process.env);
        const file = path.join(__dirname, 'data', 'campaigns.json');
        let store = { campaigns: [] };
        try { store = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
        store.campaigns = (store.campaigns || []).filter((c) => (c.subIds || []).join('/') !== [s1, s2].filter(Boolean).join('/'));
        store.campaigns.push({ name: String(name || s1), subIds: [s1, s2].filter(Boolean), advertisedItemId: itemId ? Number(itemId) : resolved.itemId, link: generated, originUrl: resolved.originUrl, linkSource: 'shopee-api' });
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(store, null, 2));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, generated, campaigns: store.campaigns }));
      } catch (e) {
        // Falha da API: não salva campanha com link quebrado nem finge sucesso.
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Não foi possível gerar o link rastreável pela API da Shopee: ' + e.message }));
      }
    });
    return;
  }
  if (url0(req).startsWith('/api/') && !authorized(req)) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    return res.end('{"error":"login"}');
  }
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/push/key') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ publicKey: push.vapidKeys().publicKey }));
  }
  if (url.pathname === '/api/push/subscribe' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
    req.on('end', () => {
      try { push.addSubscription(JSON.parse(body)); } catch {}
      push.notifyAll('AfiliadoDash', 'Notificações ativadas ✅ Você será avisado quando a comissão mudar.');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
    return;
  }
  if (url.pathname === '/api/push/test') {
    let title = 'AfiliadoDash 🔔', body = 'Teste de notificação funcionando!';
    try {
      const data = await getDashboard(process.env, 30);
      const day = data.lastCompleteDay;
      const rows = (data.series || []).filter((x) => x.date === day);
      const spend = rows.reduce((a, x) => a + x.spend, 0);
      const commission = rows.reduce((a, x) => a + x.commission, 0);
      const profit = commission - spend;
      const semSub = rows.filter((x) => x.campaignId === 'sem-sub-id').reduce((a, x) => a + x.commission, 0);
      const brl = (v) => 'R$ ' + v.toFixed(2).replace('.', ',');
      title = profit >= 0 ? '🎉 Dia de lucro!' : '💪 Dia difícil, amanhã a gente recupera';
      body = `${day.split('-').reverse().join('/')}: gasto ${brl(spend)} · comissão ${brl(commission)} · ${profit >= 0 ? 'lucro' : 'prejuízo'} ${brl(Math.abs(profit))} · ROAS ${spend > 0 ? (commission / spend).toFixed(2).replace('.', ',') : '—'}${semSub > 0 ? ' · ⚠️ ' + brl(semSub) + ' sem Sub ID (não atribuída)' : ''}`;
    } catch {}
    const results = await push.notifyAll(title, body);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, subscriptions: push.subscriptions().length, results }));
  }
  if (url.pathname === '/api/spy') {
    try {
      const q = url.searchParams.get('q') || '';
      const [spy, offers] = await Promise.all([
        fetchSpyAds(q, process.env),
        fetchTopOffers(q && q.toLowerCase() !== 'shopee' ? q : '', process.env).catch(() => []),
      ]);
      const data = { ...spy, offers };
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(data));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ads: [], warning: e.message }));
    }
  }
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

let lastNotifiedDay = null;
async function dailyPushCheck() {
  try {
    const data = await getDashboard(process.env, 30);
    const day = data.lastCompleteDay;
    if (!day || day === lastNotifiedDay) return;
    const rows = (data.series || []).filter((x) => x.date === day);
    const spend = rows.reduce((a, x) => a + x.spend, 0);
    const commission = rows.reduce((a, x) => a + x.commission, 0);
    if (!spend && !commission) return;
    const profit = commission - spend;
    const brl = (v) => 'R$ ' + v.toFixed(2).replace('.', ',');
    const semSub = rows.filter((x) => x.campaignId === 'sem-sub-id').reduce((a, x) => a + x.commission, 0);
    const title = profit > 1 ? '🎉 Dia de lucro!' : profit < -1 ? '💪 Dia difícil, amanhã a gente recupera' : '🤝 Dia no empate';
    const body = `${day.split('-').reverse().join('/')}: gasto ${brl(spend)} · comissão ${brl(commission)} · ${profit >= 0 ? 'lucro' : 'prejuízo'} ${brl(Math.abs(profit))} · ROAS ${spend > 0 ? (commission / spend).toFixed(2).replace('.', ',') : '—'}${semSub > 0 ? ' · ⚠️ ' + brl(semSub) + ' sem Sub ID (não atribuída)' : ''}`;
    const results = await push.notifyAll(title, body);
    if (results.some((r) => r === 201)) lastNotifiedDay = day;
  } catch {}
}
if (require.main === module) {
  server.listen(PORT, () => console.log('Dashboard em http://localhost:' + PORT));
  setInterval(() => {
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
    const mins = now.getHours() * 60 + now.getMinutes();
    // Janela da Shopee: confere a cada 2 min das 07h50 às 09h00; fora dela, a cada 30 min.
    if ((mins >= 470 && mins <= 540) || mins % 30 === 0) dailyPushCheck();
  }, 2 * 60 * 1000);
}
module.exports = server;
