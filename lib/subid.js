'use strict';

// Formato Shopee: utm_content = sub_id1-sub_id2-sub_id3-sub_id4-sub_id5.
// Slots vazios viram traços no fim (ex.: dashmy4gxeaf-instagram---), formato
// que já marcou conversão (saia: shortssais2/instagram), mas pouco legível e
// fácil de confundir com Sub ID vazio no relatório. Preenchemos os 5 slots:
// campanha-canal-ads-dash-v1 — identificável e sem slot vazio.
const FILLER = ['ads', 'dash', 'v1'];

function cleanSub(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
// Lista dos 5 Sub IDs enviada à API da Shopee (generateShortLink):
// campanha, canal, ads, dash, v1. Só letras e dígitos (hífen dá erro 11001).
function subIdList(subIds) {
  const subs = (subIds || []).map(cleanSub).filter(Boolean);
  if (!subs.length) return [];
  return [subs[0], subs[1] || 'instagram', ...FILLER].slice(0, 5);
}
function utmContent(subIds) { return subIdList(subIds).join('-'); }

// Lê os Sub IDs de um utm_content aceitando o formato novo e o antigo
// (com traços/slots vazios no fim). Os fillers não viram Sub ID da campanha.
function parseSubIds(utm) {
  let t = String(utm || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (t.length > 2 && FILLER.every((f, i) => t[2 + i] === f)) t = t.slice(0, 2);
  return t;
}

module.exports = { utmContent, parseSubIds, subIdList, cleanSub, FILLER };
