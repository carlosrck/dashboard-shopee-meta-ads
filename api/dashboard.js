'use strict';
// Rota serverless para a Vercel (o Render usa o server.js).
const { getDashboard } = require('../lib/handler');
module.exports = async (req, res) => {
  const pw = process.env.DASHBOARD_PASSWORD;
  if (pw) {
    const header = req.headers.authorization || '';
    const encoded = header.split(' ')[1] || '';
    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    if (decoded.slice(decoded.indexOf(':') + 1) !== pw) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Dashboard"');
      return res.status(401).send('Senha necessária');
    }
  }
  try {
    const data = await getDashboard(process.env, Number((req.query && req.query.days)) || 30);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(data);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
