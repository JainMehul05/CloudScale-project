const http = require('node:http');
const messages = new Map();
const alerts = new Map();
http.createServer(async (req, res) => {
  try {
    if (req.url === '/alerts') {
      if (req.method === 'POST') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const delivery = JSON.parse(Buffer.concat(chunks));
        for (const alert of delivery.alerts) alerts.set(alert.labels.alertname + ':' + alert.status, true);
        res.writeHead(204).end();
      } else {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify([...alerts.keys()]));
      }
      return;
    }
    if (req.method === 'POST' && req.url === '/send') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const mail = JSON.parse(Buffer.concat(chunks));
      messages.set(mail.to[0], mail.text);
      res.end('accepted');
      return;
    }
    const email = new URL(req.url, 'http://mail').searchParams.get('email');
    const message = messages.get(email);
    res.writeHead(message ? 200 : 404);
    res.end(message || 'No message');
  } catch {
    res.writeHead(400).end();
  }
}).listen(8025, '0.0.0.0');
