'use strict';
let DATA = null;
let preset = 'last';
let dateFrom = '', dateTo = '';
let campaignId = '';
let expandedCampaignId = '';
let metaTodayOnly = false;
let alertsHtml = null;

const brl = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');
const fmtDay = (d) => d ? d.split('-').reverse().join('/') : '—';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function selectedDates() {
  const dates = [...new Set(DATA.series.map((s) => s.date))].sort();
  if (preset === 'custom') return dates.filter((d) => (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo));
  if (preset === 'yesterday') { const base = DATA.lastCompleteDay || dates[dates.length - 1]; if (!base) return []; const y = new Date(base + 'T12:00:00Z'); y.setUTCDate(y.getUTCDate() - 1); return [y.toISOString().slice(0, 10)]; }
  if (preset === 'last') return DATA.lastCompleteDay ? [DATA.lastCompleteDay] : dates.slice(-1);
  if (preset === 'all') return dates;
  return dates.slice(-Number(preset));
}
function rows() {
  const dates = new Set(selectedDates());
  return DATA.series.filter((s) => dates.has(s.date) && (!campaignId || s.campaignId === campaignId));
}
function totals() {
  return rows().reduce((a, s) => ({ spend: a.spend + s.spend, commission: a.commission + s.commission, orders: a.orders + s.orders, gmv: a.gmv + (s.gmv || 0) }), { spend: 0, commission: 0, orders: 0, gmv: 0 });
}
// Comissão sem Sub ID no período (Shopee não marcou): entra no total do dia,
// mas não é de nenhuma campanha — sinalizar em vez de atribuir em silêncio.
function noSubIdTotals() {
  const dates = new Set(selectedDates());
  return DATA.series.filter((s) => s.campaignId === 'sem-sub-id' && dates.has(s.date))
    .reduce((a, s) => ({ commission: a.commission + s.commission, orders: a.orders + s.orders }), { commission: 0, orders: 0 });
}

// Submenu da campanha: últimos 7 dias (até o último dia completo), dia a dia.
// Verde = lucro no dia (comissão > gasto), vermelho = prejuízo, neutro = zerado/empate.
function campaignDailyDetail(c) {
  const dates = [...new Set(DATA.series.map((s) => s.date))].sort();
  const base = DATA.lastCompleteDay || dates[dates.length - 1];
  if (!base) return '';
  const byDate = {};
  for (const s of DATA.series) if (s.campaignId === c.id) byDate[s.date] = s;
  const rowsHtml = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(base + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - i);
    const iso = d.toISOString().slice(0, 10);
    const s = byDate[iso] || { spend: 0, commission: 0 };
    const profit = s.commission - s.spend;
    const cls = profit > 0 ? 'day-pos' : profit < 0 ? 'day-neg' : 'day-zero';
    const roas = s.spend > 0 ? (s.commission / s.spend).toFixed(2).replace('.', ',') : '—';
    const weekday = d.toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');
    rowsHtml.push(`<tr class="${cls}"><td>${weekday} ${fmtDay(iso).slice(0, 5)}</td><td>${brl(s.spend)}</td><td>${brl(s.commission)}</td><td class="${profit > 0 ? 'pos' : profit < 0 ? 'neg' : ''}"><strong>${roas}</strong></td></tr>`);
  }
  return `<div class="campaign-detail"><div class="campaign-detail-title">Últimos 7 dias · dia a dia</div>
    <table class="daily7"><thead><tr><th>Dia</th><th>Gasto</th><th>Comissão</th><th>ROAS</th></tr></thead><tbody>${rowsHtml.join('')}</tbody></table></div>`;
}
function toggleCampaignDetail(id) { expandedCampaignId = expandedCampaignId === id ? '' : id; render(); }

function campaignLink(c) { return c.affiliateLink || ''; } // só link gerado pela API Shopee; link antigo com utm colado não marca Sub ID
function linkRow(c) {
  const link = campaignLink(c);
  if (!link) return `<div class="muted">⚠️ ${esc(c.linkError || 'Link de afiliado: ainda não identificado')}</div>`;
  return `<div class="affiliate-link"><code>${esc(link)}</code><button class="btn-ghost copy-link" type="button" data-copy="${esc(link)}">Copiar link</button></div>`;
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
  const showingDates = metaTodayOnly ? [new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })] : dates;
  document.getElementById('showing').textContent = showingDates.length
    ? 'Mostrando: ' + (showingDates.length === 1 ? fmtDay(showingDates[0]) : fmtDay(showingDates[0]) + ' a ' + fmtDay(showingDates[showingDates.length - 1]))
    : 'Sem dados no período';
  const roi = t.spend > 0 ? (profit / t.spend * 100).toFixed(0).replace('-', '−') + '%' : '—';
  document.getElementById('kpis').innerHTML = [
    ['ROAS', roas === null ? '—' : roas.toFixed(2).replace('.', ','), 'retorno sobre o gasto', roas === null ? '#ee4d2d' : roas >= 1 ? '#2fbf71' : '#ff5c5c'],
    ['Gasto Meta Ads', brl(t.spend), 'investimento no período', '#2f7bff'],
    ['Comissão Shopee', brl(t.commission), t.orders + ' pedido(s) no período' + (!campaignId && noSubIdTotals().orders ? ' · ' + brl(noSubIdTotals().commission) + ' sem Sub ID' : ''), '#ffb020'],
    ['GMV (valor vendido)', brl(t.gmv || 0), 'total vendido no período', '#b07bff'],
    ['Lucro', brl(profit), 'ROI ' + roi, profit >= 0 ? '#2ee59d' : '#ff6b6b'],
  ].map(([l, v, sub, accent], i) => `<div class="kpi" style="--accent:${accent}"><div class="label">${l}</div><div class="value ${i === 4 ? (profit >= 0 ? 'pos' : 'neg') : ''}">${v}</div><div class="sub">${sub}</div></div>`).join('');

  const camps = campaignId ? DATA.campaigns.filter((c) => c.id === campaignId) : [];
  document.getElementById('commission').innerHTML = commissionAlerts() + camps.filter((c) => c.offer || campaignLink(c)).map((c) => {
    const o = c.offer;
    const rate = o ? parseFloat(o.commissionRate) * 100 : null;
    return `<div class="card"><div class="muted">Comissão atual do produto anunciado · ${esc(c.name)} · Sub ID ${esc((c.subIds || []).join('/'))}</div>
      ${o ? `<div class="big">${rate.toFixed(1).replace('.', ',')}% <span class="muted">${brl(parseFloat(o.commission))} por venda · preço ${brl(parseFloat(o.priceMin))}</span></div>
      <div class="muted">${o.imageUrl ? `<img class="thumb" src="${esc(o.imageUrl)}" alt="" loading="lazy"> ` : ''}${esc(o.productName || '')}</div>` : ''}
      <div class="muted" style="margin-top:10px">Link rastreável de afiliado</div>${linkRow(c)}</div>`;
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
    return `<tr><td>${fmtDay(d)}</td><td>${brl(spend)}</td><td>${brl(commission)}</td><td class="${p >= 0 ? 'pos' : 'neg'}">${brl(p)}</td><td class="${spend > 0 ? (commission / spend >= 1 ? 'pos' : 'neg') : ''}">${spend > 0 ? (commission / spend).toFixed(2).replace('.', ',') : '—'}</td></tr>`;
  }).join('');

  document.getElementById('campaigns').innerHTML = DATA.campaigns.map((c) => {
    const sel = rows().filter((s) => s.campaignId === c.id).reduce((a, s) => ({ spend: a.spend + s.spend, commission: a.commission + s.commission }), { spend: 0, commission: 0 });
    const p = sel.commission - sel.spend;
    const expanded = expandedCampaignId === c.id;
    return `<div class="card campaign" onclick="toggleCampaign('${c.id}')"><div><button type="button" class="campaign-name" onclick="event.stopPropagation();toggleCampaignDetail('${c.id}')" aria-expanded="${expanded}"><strong>${esc(c.name)}</strong><span class="campaign-chevron">${expanded ? '▾' : '▸'}</span></button> <span class="badge">${c.status === 'ACTIVE' ? 'ativa' : c.status ? 'desativada' : '—'}</span> ${c.subIdPending ? '<span class="muted">· Sub ID pendente</span>' : ''}
      <div class="muted">Sub ID ${esc((c.subIds || []).join('/') || '—')} · toque no nome pra ver os últimos 7 dias</div>${linkRow(c)}</div>
      <div class="metrics"><div><span>Gasto</span><strong>${brl(sel.spend)}</strong></div><div><span>Comissão</span><strong>${brl(sel.commission)}</strong></div><div><span>Lucro</span><strong class="${p >= 0 ? 'pos' : 'neg'}">${brl(p)}</strong></div><div><span>ROAS</span><strong class="${sel.spend > 0 && sel.commission / sel.spend >= 1 ? 'pos' : 'neg'}">${sel.spend > 0 ? (sel.commission / sel.spend).toFixed(2).replace('.', ',') : '—'}</strong></div></div>${expanded ? campaignDailyDetail(c) : ''}</div>`;
  }).join('') + (!campaignId && noSubIdTotals().orders ? `<div class="card"><strong>⚠️ Sem Sub ID — origem não identificada</strong> <span class="badge">não atribuída</span><div class="muted">A Shopee não marcou o Sub ID nessa(s) venda(s), então ela não entra em nenhuma campanha acima — pode ser de um anúncio em teste. Confira clique/pedido no Portal do Afiliado antes de julgar o teste.</div><div class="metrics"><div><span>Comissão</span><strong>${brl(noSubIdTotals().commission)}</strong></div><div><span>Pedidos</span><strong>${noSubIdTotals().orders}</strong></div></div></div>` : '')
    + (DATA.unassigned && DATA.unassigned.orders ? `<div class="card muted">Comissão sem campanha vinculada: ${brl(DATA.unassigned.commission)} (${DATA.unassigned.orders} pedidos)</div>` : '');

  const daySet = new Set(dates);
  const products = DATA.pendingProducts.filter((p) => daySet.has(p.date) && (!campaignId || p.campaignId === campaignId));
  document.getElementById('products').innerHTML = products.length ? products.map((p) =>
    `<div class="card product">${p.image ? `<img class="thumb" src="${esc(p.image)}" alt="" loading="lazy">` : '<div class="thumb thumb-empty">🛍️</div>'}<div><strong>${esc(p.name)}</strong>${p.noSubId || p.campaignId === 'sem-sub-id' ? ' <span class="badge">⚠️ sem Sub ID</span>' : ''}<div class="muted">${fmtDay(p.date)} · ${esc(p.shopName)} · ${p.orders} pedido(s)</div></div><div class="amount">${brl(p.commission)}</div></div>`
  ).join('') : '<div class="card muted">Nenhum produto pendente no período selecionado.</div>';

  renderMeta(metaTodayOnly ? [new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })] : dates);
  document.getElementById('registeredCampaigns').innerHTML = DATA.campaigns.map((c) =>
    `<div class="card"><strong>${esc(c.name)}</strong><div class="muted">Sub ID ${esc((c.subIds || []).join('/') || '—')}${c.advertisedItemId ? ' · item ' + esc(c.advertisedItemId) : ''}</div>${linkRow(c)}</div>`).join('');
  document.getElementById('foot').textContent = 'Atualizado em ' + new Date(DATA.generatedAt).toLocaleString('pt-BR') +
    (DATA.warnings && DATA.warnings.length ? ' · Avisos: ' + DATA.warnings.join(' | ') : '');
}

function renderMeta(dates) {
  const daySet = new Set(dates);
  const mapped = (DATA.metaCampaigns || []).map((m) => {
    let spend = 0, impressions = 0, clicks = 0;
    for (const d of Object.keys(m.daily || {})) if (daySet.has(d)) { spend += m.daily[d].spend; impressions += m.daily[d].impressions; clicks += m.daily[d].clicks; }
    const camp = DATA.campaigns.find((c) => c.metaCampaignId === m.id || c.name === m.name);
    const commission = camp ? DATA.series.filter((x) => x.campaignId === camp.id && daySet.has(x.date)).reduce((a, x) => a + x.commission, 0) : 0;
    return { ...m, spend, impressions, clicks, commission, roas: spend > 0 && commission > 0 ? commission / spend : null, ctr: impressions ? clicks / impressions * 100 : 0, cpc: clicks ? spend / clicks : 0, cpm: impressions ? spend / impressions * 1000 : 0 };
  });
  const selectedCamp = campaignId ? (DATA.campaigns.find((c) => c.id === campaignId) || {}) : null;
  const inSelection = (m) => !selectedCamp || selectedCamp.metaCampaignId === m.id || selectedCamp.name === m.name;
  // Dia sem gasto (ex.: Ontem com ads pausados) ainda pode ter comissão de cookie:
  // manter a linha. Se tudo estiver zerado, mostrar as campanhas zeradas em vez de tabela vazia.
  let list = mapped.filter((m) => (m.spend > 0 || m.impressions > 0 || m.commission > 0) && inSelection(m));
  if (!list.length) list = mapped.filter(inSelection);
  const tot = list.reduce((a, m) => ({ spend: a.spend + m.spend, impressions: a.impressions + m.impressions, clicks: a.clicks + m.clicks }), { spend: 0, impressions: 0, clicks: 0 });
  const num = (v) => Math.round(v).toLocaleString('pt-BR');
  document.getElementById('metaKpis').innerHTML = [
    ['Gasto total', brl(tot.spend), list.filter((m) => m.spend > 0).length + ' campanha(s) com gasto', '#2f7bff'],
    ['Cliques', num(tot.clicks), 'CPC médio ' + brl(tot.clicks ? tot.spend / tot.clicks : 0), '#ee4d2d'],
    ['Impressões', num(tot.impressions), 'CPM médio ' + brl(tot.impressions ? tot.spend / tot.impressions * 1000 : 0), '#ffb020'],
    ['CTR médio', (tot.impressions ? tot.clicks / tot.impressions * 100 : 0).toFixed(2).replace('.', ',') + '%', 'cliques por impressão', '#2ee59d'],
  ].map(([l, v, sub, accent]) => `<div class="kpi" style="--accent:${accent}"><div class="label">${l}</div><div class="value">${v}</div><div class="sub">${sub}</div></div>`).join('');
  document.querySelector('#metaTable tbody').innerHTML = list.length ? list.map((m) => `<tr>
    <td><strong>${esc(m.name)}</strong></td>
    <td class="${m.status === 'ACTIVE' ? 'status-active' : 'status-paused'}">${m.status === 'ACTIVE' ? 'Ativa' : m.status === 'PAUSED' ? 'Pausada' : esc(m.status || '—')}</td>
    <td>${m.dailyBudget ? brl(m.dailyBudget) : '—'}</td><td>${brl(m.spend)}</td><td>${num(m.impressions)}</td><td>${num(m.clicks)}</td>
    <td>${m.ctr.toFixed(2).replace('.', ',')}%</td><td>${brl(m.cpc)}</td><td>${brl(m.cpm)}</td><td class="${m.roas === null ? '' : m.roas >= 1 ? 'pos' : 'neg'}">${m.roas === null ? '—' : m.roas.toFixed(2).replace('.', ',')}</td></tr>`).join('')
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
document.querySelectorAll('#presets button[data-preset]').forEach((b) => b.onclick = () => {
  preset = b.dataset.preset; document.getElementById('customRange').hidden = preset !== 'custom';
  metaTodayOnly = false; document.getElementById('metaToday').classList.remove('active');
  document.querySelectorAll('#presets button[data-preset]').forEach((x) => x.classList.toggle('active', x === b));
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
  document.getElementById('view-meta').hidden = view !== 'meta'; document.getElementById('metaToday').hidden = view !== 'meta'; if (view !== 'meta' && metaTodayOnly) { metaTodayOnly = false; document.getElementById('metaToday').classList.remove('active'); document.querySelectorAll('#presets button[data-preset]').forEach((x) => x.classList.toggle('active', x.dataset.preset === preset)); render(); }
  document.getElementById('view-novo').hidden = view !== 'novo';
  document.getElementById('presets').hidden = view === 'novo';
  document.querySelector('.topbar h1').textContent = view === 'meta' ? 'Meta Ads' : view === 'novo' ? 'Novo produto' : 'Visão geral';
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


document.addEventListener('click', async (e) => {
  const copyBtn = e.target.closest('[data-copy]');
  if (copyBtn) {
    e.preventDefault(); e.stopPropagation();
    try { await navigator.clipboard.writeText(copyBtn.dataset.copy); copyBtn.textContent = 'Copiado!'; }
    catch { copyBtn.textContent = 'Selecione e copie'; }
    setTimeout(() => { copyBtn.textContent = 'Copiar link'; }, 2000);
    return;
  }
  if (e.target.id === 'metaToday') {
    metaTodayOnly = !metaTodayOnly; e.target.classList.toggle('active', metaTodayOnly);
    document.querySelectorAll('#presets button[data-preset]').forEach((x) => x.classList.toggle('active', !metaTodayOnly && x.dataset.preset === preset));
    render();
  }
});
