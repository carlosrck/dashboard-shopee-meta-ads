'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'data');
function loadJson(name, fallback) { try { return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')); } catch { return fallback; } }
function saveJson(name, value) { try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, name), JSON.stringify(value)); } catch {} }

function b64u(buf) { return Buffer.from(buf).toString('base64url'); }
function vapidKeys() {
  let keys = loadJson('vapid.json', null);
  if (!keys) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pub = publicKey.export({ type: 'spki', format: 'der' }).subarray(-65);
    const priv = privateKey.export({ type: 'pkcs8', format: 'der' });
    keys = { publicKey: b64u(pub), privateKey: b64u(priv) };
    saveJson('vapid.json', keys);
  }
  return keys;
}
function subscriptions() { return loadJson('push-subscriptions.json', []); }
function addSubscription(sub) {
  const list = subscriptions().filter((s) => s.endpoint !== sub.endpoint);
  list.push(sub); saveJson('push-subscriptions.json', list);
}
function vapidJwt(endpoint) {
  const keys = vapidKeys();
  const aud = new URL(endpoint).origin;
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const payload = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:carlosrck@gmail.com' }));
  const data = `${header}.${payload}`;
  const key = crypto.createPrivateKey({ key: Buffer.from(keys.privateKey, 'base64url'), type: 'pkcs8', format: 'der' });
  const sig = crypto.sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' });
  return { jwt: `${data}.${b64u(sig)}`, publicKey: keys.publicKey };
}
// Web Push aes128gcm (RFC 8291) sem dependências.
async function sendPush(sub, payloadObj) {
  const payload = Buffer.from(JSON.stringify(payloadObj));
  const uaPublic = Buffer.from(sub.keys.p256dh, 'base64url');
  const authSecret = Buffer.from(sub.keys.auth, 'base64url');
  const ecdh = crypto.createECDH('prime256v1');
  const asPublic = ecdh.generateKeys();
  const shared = ecdh.computeSecret(uaPublic);
  const salt = crypto.randomBytes(16);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const encrypted = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0); header.writeUInt32BE(4096, 16); header[20] = asPublic.length;
  const body = Buffer.concat([header, asPublic, encrypted]);
  const { jwt, publicKey } = vapidJwt(sub.endpoint);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', TTL: '86400',
      Authorization: `vapid t=${jwt}, k=${publicKey}`,
    },
    body,
  });
  if (res.status === 404 || res.status === 410) {
    saveJson('push-subscriptions.json', subscriptions().filter((s) => s.endpoint !== sub.endpoint));
  }
  return res.status;
}
async function notifyAll(title, body) {
  const results = [];
  for (const sub of subscriptions()) { try { results.push(await sendPush(sub, { title, body })); } catch (e) { results.push('erro: ' + e.message); } }
  return results;
}
module.exports = { vapidKeys, addSubscription, notifyAll, subscriptions };
