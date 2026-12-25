'use strict';
let DATA = null;
let preset = 'last';
let dateFrom = '', dateTo = '';
let campaignId = '';
let alertsHtml = null;

const brl = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');
const fmtDay = (d) => d ? d.split('-').reverse().join('/') : '—';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function selectedDates() {
  const dates = [...new Set(DATA.series.map((s) => s.date))].sort();
  if (preset === 'custom') return dates.filter((d) => (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo));
  if (preset === 'yesterday') { const base = DATA.lastCompleteDay || dates[dates.length - 1]; const y = new Date(base + 'T12:00:00Z'); y.setUTCDate(y.getUTCDate() - 1); return dates.filter((d) => d === y.toISOString().slice(0, 10)); }
  if (preset === 'last') return DATA.lastCompleteDay ? [DATA.lastCompleteDay] : dates.slice(-1);
  if (preset === 'all') return dates;
  return dates.slice(-Number(preset));
}
function rows() {
  const dates = new Set(selectedDates());
  return DATA.series.filter((s) => dates.has(s.date) && (!campaignId || s.campaignId === campaignId));
}
function totals() {
  return rows().reduce((a, s) => ({ spend: a.spend + s.spend, commission: a.commission + s.commission, orders: a.orders + s.orders }), { spend: 0, commission: 0, orders: 0 });
}

function commissionAlerts() {
  if (alertsHtml !== null) return alertsHtml;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('commissionRates') || '{}'); } catch {}
  const alerts = [];
  for (const c of DATA.campaigns) {
    if (!c.offer) continue;
    const rate = parseFloat(c.offer.commissionRate);
    const key = c.metaCampaignId || c.name;
    if (saved[key] !== undefined && saved[key] !== rate) {
      alerts.push(`<div class="warn"><strong>⚠️ Comissão mudou — ${esc(c.name)}</strong><br>De ${(saved[key] * 100).toFixed(1).replace('.', ',')}% para ${(rate * 100).toFixed(1).replace('.', ',')}% · agora ${brl(parseFloat(c.offer.commission))} por venda · ${esc(c.offer.productName || '')}</div>`);
    }
    saved[key] = rate;
  }
  localStorage.setItem('commissionRates', JSON.stringify(saved));
  alertsHtml = alerts.join('');
  return alertsHtml;
}
function render() {
  const t = totals();
  const profit = t.commission - t.spend;
  const roas = t.spend > 0 ? t.commission / t.spend : null;
  const dates = selectedDates();
  document.getElementById('showing').textContent = dates.length
    ? 'Mostrando: ' + (dates.length === 1 ? fmtDay(dates[0]) : fmtDay(dates[0]) + ' a ' + fmtDay(dates[dates.length - 1]))
    : 'Sem dados no período';
  const roi = t.spend > 0 ? (profit / t.spend * 100).toFixed(0).replace('-', '−') + '%' : '—';
  document.getElementById('kpis').innerHTML = [
    ['ROAS', roas === null ? '—' : roas.toFixed(2).replace('.', ','), 'retorno sobre o gasto', '#ee4d2d'],
    ['Gasto Meta Ads', brl(t.spend), 'investimento no período', '#2f7bff'],
    ['Comissão Shopee', brl(t.commission), t.orders + ' pedido(s) no período', '#ffb020'],
    ['Lucro', brl(profit), 'ROI ' + roi, profit >= 0 ? '#2ee59d' : '#ff6b6b'],
  ].map(([l, v, sub, accent], i) => `<div class="kpi" style="--accent:${accent}"><div class="label">${l}</div><div class="value ${i === 3 ? (profit >= 0 ? 'pos' : 'neg') : ''}">${v}</div><div class="sub">${sub}</div></div>`).join('');

  const camps = DATA.campaigns.filter((c) => !campaignId || c.id === campaignId);
  document.getElementById('commission').innerHTML = commissionAlerts() + camps.filter((c) => c.offer).map((c) => {
    const o = c.offer;
    const rate = parseFloat(o.commissionRate) * 100;
    return `<div class="card"><div class="muted">Comissão atual do produto anunciado · ${esc(c.name)} · Sub ID ${esc((c.subIds || []).join('/'))}</div>
      <div class="big">${rate.toFixed(1).replace('.', ',')}% <span class="muted">${brl(parseFloat(o.commission))} por venda · preço ${brl(parseFloat(o.priceMin))}</span></div>
      <div class="muted">${o.imageUrl ? `<img class="thumb" src="${esc(o.imageUrl)}" alt="" loading="lazy"> ` : ''}${esc(o.productName || '')}</div></div>`;
  }).join('');

  const byDay = {};
  for (const s of rows()) { byDay[s.date] = byDay[s.date] || { spend: 0, commission: 0 }; byDay[s.date].spend += s.spend; byDay[s.date].commission += s.commission; }
  const days = Object.keys(byDay).sort();
  const max = Math.max(1, ...days.map((d) => Math.abs(byDay[d].commission - byDay[d].spend)));
  document.getElementById('chart').innerHTML = days.map((d) => {
    const p = byDay[d].commission - byDay[d].spend;
    const h = Math.max(4, Math.round(Math.abs(p) / max * 100));
    return `<div class="bar" title="${fmtDay(d)} lucro ${brl(p)}"><div class="col ${p < 0 ? 'neg' : ''}" style="height:${h}px"></div><span>${d.slice(8)}/${d.slice(5, 7)}</span></div>`;
  }).join('');
  document.querySelector('#daily tbody').innerHTML = days.map((d) => {
    const { spend, commission } = byDay[d]; const p = commission - spend;
    return `<tr><td>${fmtDay(d)}</td><td>${brl(spend)}</td><td>${brl(commission)}</td><td class="${p >= 0 ? 'pos' : 'neg'}">${brl(p)}</td><td>${spend > 0 ? (commission / spend).toFixed(2).replace('.', ',') : '—'}</td></tr>`;
  }).join('');

  document.getElementById('campaigns').innerHTML = DATA.campaigns.map((c) => {
    const sel = rows().filter((s) => s.campaignId === c.id).reduce((a, s) => ({ spend: a.spend + s.spend, commission: a.commission + s.commission }), { spend: 0, commission: 0 });
    const p = sel.commission - sel.spend;
    return `<div class="card campaign" onclick="toggleCampaign('${c.id}')"><div><strong>${esc(c.name)}</strong> <span class="badge">ativa</span> ${c.subIdPending ? '<span class="muted">· Sub ID pendente</span>' : ''}
      <div class="muted">Sub ID ${esc((c.subIds || []).join('/') || '—')}</div></div>
      <div class="metrics"><div><span>Gasto</span><strong>${brl(sel.spend)}</strong></div><div><span>Comissão</span><strong>${brl(sel.commission)}</strong></div><div><span>Lucro</span><strong class="${p >= 0 ? 'pos' : 'neg'}">${brl(p)}</strong></div><div><span>ROAS</span><strong>${sel.spend > 0 ? (sel.commission / sel.spend).toFixed(2).replace('.', ',') : '—'}</strong></div></div></div>`;
  }).join('') + (DATA.unassigned && DATA.unassigned.orders ? `<div class="card muted">Comissão sem campanha vinculada: ${brl(DATA.unassigned.commission)} (${DATA.unassigned.orders} pedidos)</div>` : '');

  const daySet = new Set(dates);
  const products = DATA.pendingProducts.filter((p) => daySet.has(p.date) && (!campaignId || p.campaignId === campaignId));
  document.getElementById('products').innerHTML = products.length ? products.map((p) =>
    `<div class="card product">${p.image ? `<img class="thumb" src="${esc(p.image)}" alt="" loading="lazy">` : '<div class="thumb thumb-empty">🛍️</div>'}<div><strong>${esc(p.name)}</strong><div class="muted">${fmtDay(p.date)} · ${esc(p.shopName)} · ${p.orders} pedido(s)</div></div><div class="amount">${brl(p.commission)}</div></div>`
  ).join('') : '<div class="card muted">Nenhum produto pendente no período selecionado.</div>';

  renderMeta(dates);
  document.getElementById('registeredCampaigns').innerHTML = DATA.campaigns.map((c) =>
    `<div class="card"><strong>${esc(c.name)}</strong><div class="muted">Sub ID ${esc((c.subIds || []).join('/') || '—')}${c.advertisedItemId ? ' · item ' + esc(c.advertisedItemId) : ''}</div></div>`).join('');
  document.getElementById('foot').textContent = 'Atualizado em ' + new Date(DATA.generatedAt).toLocaleString('pt-BR') +
    (DATA.warnings && DATA.warnings.length ? ' · Avisos: ' + DATA.warnings.join(' | ') : '');
}

function renderMeta(dates) {
  const daySet = new Set(dates);
  const list = (DATA.metaCampaigns || []).map((m) => {
    let spend = 0, impressions = 0, clicks = 0;
    for (const d of Object.keys(m.daily || {})) if (daySet.has(d)) { spend += m.daily[d].spend; impressions += m.daily[d].impressions; clicks += m.daily[d].clicks; }
    const camp = DATA.campaigns.find((c) => c.metaCampaignId === m.id || c.name === m.name);
    const commission = camp ? DATA.series.filter((x) => x.campaignId === camp.id && daySet.has(x.date)).reduce((a, x) => a + x.commission, 0) : 0;
    return { ...m, spend, impressions, clicks, commission, roas: spend > 0 && commission > 0 ? commission / spend : null, ctr: impressions ? clicks / impressions * 100 : 0, cpc: clicks ? spend / clicks : 0, cpm: impressions ? spend / impressions * 1000 : 0 };
  }).filter((m) => m.spend > 0 || m.impressions > 0);
  const tot = list.reduce((a, m) => ({ spend: a.spend + m.spend, impressions: a.impressions + m.impressions, clicks: a.clicks + m.clicks }), { spend: 0, impressions: 0, clicks: 0 });
  const num = (v) => Math.round(v).toLocaleString('pt-BR');
  document.getElementById('metaKpis').innerHTML = [
    ['Gasto total', brl(tot.spend), list.length + ' campanha(s) com gasto', '#2f7bff'],
    ['Cliques', num(tot.clicks), 'CPC médio ' + brl(tot.clicks ? tot.spend / tot.clicks : 0), '#ee4d2d'],
    ['Impressões', num(tot.impressions), 'CPM médio ' + brl(tot.impressions ? tot.spend / tot.impressions * 1000 : 0), '#ffb020'],
    ['CTR médio', (tot.impressions ? tot.clicks / tot.impressions * 100 : 0).toFixed(2).replace('.', ',') + '%', 'cliques por impressão', '#2ee59d'],
  ].map(([l, v, sub, accent]) => `<div class="kpi" style="--accent:${accent}"><div class="label">${l}</div><div class="value">${v}</div><div class="sub">${sub}</div></div>`).join('');
  document.querySelector('#metaTable tbody').innerHTML = list.length ? list.map((m) => `<tr>
    <td><strong>${esc(m.name)}</strong></td>
    <td class="${m.status === 'ACTIVE' ? 'status-active' : 'status-paused'}">${m.status === 'ACTIVE' ? 'Ativa' : m.status === 'PAUSED' ? 'Pausada' : esc(m.status || '—')}</td>
    <td>${m.dailyBudget ? brl(m.dailyBudget) : '—'}</td><td>${brl(m.spend)}</td><td>${num(m.impressions)}</td><td>${num(m.clicks)}</td>
    <td>${m.ctr.toFixed(2).replace('.', ',')}%</td><td>${brl(m.cpc)}</td><td>${brl(m.cpm)}</td><td>${m.roas === null ? '—' : m.roas.toFixed(2).replace('.', ',')}</td></tr>`).join('')
    : '<tr><td colspan="10" class="muted">Nenhuma campanha com gasto no período.</td></tr>';
}
function toggleCampaign(id) { campaignId = campaignId === id ? '' : id; document.getElementById('campaignFilter').value = campaignId; render(); }
async function load() {
  if (!sessionStorage.getItem('dash_logged') && !localStorage.getItem('dash_keep')) { showLogin(); return; }
  const res = await fetch('/api/dashboard?days=30');
  if (res.status === 401) { showLogin(); return; }
  DATA = await res.json();
  document.getElementById('login').hidden = true;
  document.getElementById('appShell').hidden = false;
  if (DATA.mode === 'demo') {
    document.getElementById('banner').innerHTML = `<div class="warn"><strong>Modo demonstração</strong> — dados de exemplo, não são suas vendas. Configure as variáveis <code>${DATA.missing.join(', ')}</code> no Render/Vercel para ligar suas contas (veja o README).</div>`;
  }
  const existing = document.getElementById('pfExisting');
  existing.innerHTML = '<option value="">Não — produto/campanha nova</option>' + DATA.campaigns.filter((c) => (c.subIds || []).length).map((c) => `<option value="${esc(c.subIds.join('/'))}">${esc(c.name)} · Sub ID ${esc(c.subIds.join('/'))}</option>`).join('');
  const sel = document.getElementById('campaignFilter');
  sel.innerHTML = '<option value="">Todas as campanhas</option>' + DATA.campaigns.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  render();
  setupPush();
}
document.getElementById('refresh').onclick = load;
document.querySelectorAll('#presets button').forEach((b) => b.onclick = () => {
  preset = b.dataset.preset; document.getElementById('customRange').hidden = preset !== 'custom';
  document.querySelectorAll('#presets button').forEach((x) => x.classList.toggle('active', x === b));
  render();
});
document.querySelectorAll('#customRange input[type=date]').forEach((i) => i.onclick = () => { try { i.showPicker(); } catch {} });
document.getElementById('dateFrom').onchange = (e) => { dateFrom = e.target.value; render(); };
document.getElementById('dateTo').onchange = (e) => { dateTo = e.target.value; render(); };
document.getElementById('campaignFilter').onchange = (e) => { campaignId = e.target.value; render(); };
function showLogin() {
  document.getElementById('login').hidden = false;
  document.getElementById('appShell').hidden = true;
}
document.getElementById('loginForm').onsubmit = async (e) => {
  e.preventDefault();
  const err = document.getElementById('loginError');
  err.textContent = '';
  const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: document.getElementById('loginPass').value }) });
  if (res.ok) { sessionStorage.setItem('dash_logged', '1'); if (document.getElementById('keepLogged').checked) localStorage.setItem('dash_keep', '1'); else localStorage.removeItem('dash_keep'); load(); } else err.textContent = 'Senha incorreta, tenta de novo.';
};
document.querySelectorAll('.side-nav a').forEach((a) => a.onclick = (e) => {
  e.preventDefault();
  document.querySelectorAll('.side-nav a').forEach((x) => x.classList.toggle('active', x === a));
  const view = a.dataset.view || 'overview';
  document.getElementById('view-overview').hidden = view !== 'overview';
  document.getElementById('view-meta').hidden = view !== 'meta';
  document.getElementById('view-novo').hidden = view !== 'novo';
  document.getElementById('view-espiao').hidden = view !== 'espiao';
  document.getElementById('presets').hidden = view === 'novo' || view === 'espiao';
  document.querySelector('.topbar h1').textContent = view === 'meta' ? 'Meta Ads' : view === 'novo' ? 'Novo produto' : view === 'espiao' ? 'Espião de achadinhos' : 'Visão geral';
  if (a.dataset.scroll) document.getElementById(a.dataset.scroll).scrollIntoView({ behavior: 'smooth' });
});
document.getElementById('productForm').onsubmit = async (e) => {
  e.preventDefault();
  const box = document.getElementById('generatedLink');
  box.innerHTML = '<div class="card muted">Gerando link…</div>';
  const payload = {
    link: document.getElementById('pfLink').value.trim(),
    subId1: (document.getElementById('pfExisting').value.split('/')[0] || ''),
    subId2: (document.getElementById('pfExisting').value.split('/')[1] || ''),
    itemId: document.getElementById('pfItem').value.trim(),
  };
  try {
    const res = await fetch('/api/campaigns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Erro ao gerar');
    box.innerHTML = `<div class="generated"><strong>Link rastreável gerado ✅</strong><code>${esc(data.generated)}</code>
      <button class="btn-ghost" type="button" onclick="navigator.clipboard.writeText('${esc(data.generated)}');this.textContent='Copiado!'">Copiar link</button>
      <span class="muted">Cole esse link no anúncio do Meta Ads. O dashboard reconhece a campanha sozinho pelo Sub ID e cruza gasto com comissão. Sub ID gerado: ${esc((data.campaigns[data.campaigns.length - 1] || {}).subIds?.join('/') || '')}.</span></div>`;
    await load();
  } catch (err) {
    box.innerHTML = '<div class="card" style="color:var(--red)">' + esc(err.message) + '</div>';
  }
};
load().catch((e) => { document.getElementById('banner').innerHTML = '<div class="warn">Erro ao carregar: ' + esc(e.message) + '</div>'; });

// Notificações push
async function setupPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    if (Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission !== 'granted') return;
    const { publicKey } = await (await fetch('/api/push/key')).json();
    const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    let sub = await reg.pushManager.getSubscription();
    if (sub) await sub.unsubscribe().catch(() => {});
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub) });
  } catch {}
}

document.getElementById('spyForm').onsubmit = async (e) => {
  e.preventDefault();
  const box = document.getElementById('spyResults');
  box.innerHTML = '<p class="muted">Buscando anúncios ativos…</p>';
  try {
    const q = document.getElementById('spyQ').value.trim();
    const res = await fetch('/api/spy?q=' + encodeURIComponent(q));
    const data = await res.json();
    let html = '';
    if (data.warning) html += '<div class="warn">' + esc(data.warning) + '</div>';
    if (data.ads && data.ads.length) {
      html += '<h3>🔥 Anúncios escalados (mais tempo no ar primeiro)</h3>' + data.ads.map((a) => `<div class="card" style="margin-bottom:10px">
      <strong>${esc(a.page)}</strong> ${a.scaled ? '<span class="badge">🔥 ESCALADO</span>' : ''}
      <span class="muted">no ar há ${a.daysActive} dia(s) · desde ${esc((a.since || '').slice(0, 10).split('-').reverse().join('/'))} · ${esc((a.platforms || []).join(', '))}</span><br>
      <span class="muted">👥 ${a.affiliates} página(s)/afiliado(s) anunciando produto parecido</span>
      <p style="margin:6px 0">${esc(a.text)}</p>
      ${a.title ? '<p class="muted" style="margin:2px 0">' + esc(a.title) + '</p>' : ''}
      ${a.snapshot ? '<a href="' + esc(a.snapshot) + '" target="_blank" rel="noopener">Ver anúncio na biblioteca ↗</a>' : ''}
    </div>`).join('');
    } else if (!data.warning) html += '<p class="muted">Nenhum anúncio ativo encontrado pra essa busca.</p>';
    if (data.offers && data.offers.length) {
      html += '<h3>🏆 Mais vendidos / maior comissão na Shopee</h3>' + data.offers.map((o) => `<div class="card" style="margin-bottom:10px;display:flex;gap:12px;align-items:center">
      ${o.imageUrl ? '<img src="' + esc(o.imageUrl) + '" style="width:56px;height:56px;object-fit:cover;border-radius:8px">' : ''}
      <div><strong>${esc(o.productName || '')}</strong><br>
      <span class="muted">${esc(o.shopName || '')} · ${brl(parseFloat(o.priceMin))} · comissão ${(parseFloat(o.commissionRate) * 100).toFixed(1).replace('.', ',')}% (${brl(parseFloat(o.commission))}/venda)</span></div>
    </div>`).join('');
    }
    box.innerHTML = html;
  } catch (err) { box.innerHTML = '<div class="warn">' + esc(err.message) + '</div>'; }
};
