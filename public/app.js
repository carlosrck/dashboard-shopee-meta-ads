'use strict';
let DATA = null;
let preset = 'last';
let oneDay = '';
let campaignId = '';

const brl = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');
const fmtDay = (d) => d ? d.split('-').reverse().join('/') : '—';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function selectedDates() {
  const dates = [...new Set(DATA.series.map((s) => s.date))].sort();
  if (oneDay) return dates.filter((d) => d === oneDay);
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
  document.getElementById('commission').innerHTML = camps.filter((c) => c.offer).map((c) => {
    const o = c.offer;
    const rate = parseFloat(o.commissionRate) * 100;
    return `<div class="card"><div class="muted">Comissão atual do produto anunciado · ${esc(c.name)} · Sub ID ${esc((c.subIds || []).join('/'))}</div>
      <div class="big">${rate.toFixed(1).replace('.', ',')}% <span class="muted">${brl(parseFloat(o.commission))} por venda · preço ${brl(parseFloat(o.priceMin))}</span></div>
      <div class="muted">${esc(o.productName || '')}</div></div>`;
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
    `<div class="card product"><div><strong>${esc(p.name)}</strong><div class="muted">${fmtDay(p.date)} · ${esc(p.shopName)} · ${p.orders} pedido(s)</div></div><div class="amount">${brl(p.commission)}</div></div>`
  ).join('') : '<div class="card muted">Nenhum produto pendente no período selecionado.</div>';

  document.getElementById('foot').textContent = 'Atualizado em ' + new Date(DATA.generatedAt).toLocaleString('pt-BR') +
    (DATA.warnings && DATA.warnings.length ? ' · Avisos: ' + DATA.warnings.join(' | ') : '');
}

function toggleCampaign(id) { campaignId = campaignId === id ? '' : id; document.getElementById('campaignFilter').value = campaignId; render(); }
async function load() {
  const res = await fetch('/api/dashboard?days=30');
  DATA = await res.json();
  if (DATA.mode === 'demo') {
    document.getElementById('banner').innerHTML = `<div class="warn"><strong>Modo demonstração</strong> — dados de exemplo, não são suas vendas. Configure as variáveis <code>${DATA.missing.join(', ')}</code> no Render/Vercel para ligar suas contas (veja o README).</div>`;
  }
  const sel = document.getElementById('campaignFilter');
  sel.innerHTML = '<option value="">Todas as campanhas</option>' + DATA.campaigns.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  render();
}
document.getElementById('refresh').onclick = load;
document.querySelectorAll('#presets button').forEach((b) => b.onclick = () => {
  preset = b.dataset.preset; oneDay = ''; document.getElementById('oneDay').value = '';
  document.querySelectorAll('#presets button').forEach((x) => x.classList.toggle('active', x === b));
  render();
});
document.getElementById('oneDay').onchange = (e) => { oneDay = e.target.value; render(); };
document.getElementById('campaignFilter').onchange = (e) => { campaignId = e.target.value; render(); };
load().catch((e) => { document.getElementById('banner').innerHTML = '<div class="warn">Erro ao carregar: ' + esc(e.message) + '</div>'; });
