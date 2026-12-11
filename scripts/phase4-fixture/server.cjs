const http = require('node:http');
const { gzipSync } = require('node:zlib');
http.createServer((req, res) => {
  if (req.url === '/?phase4-check=instance') {
    res.setHeader('content-type', 'text/plain');
    res.end(require('node:os').hostname());
    return;
  }
  if (req.url === '/?phase4-check=proxy') {
    const body = gzipSync(JSON.stringify({
      receivedCookie: Boolean(req.headers.cookie),
      receivedAuthorization: Boolean(req.headers.authorization),
    }));
    res.setHeader('content-type', 'application/json');
    res.setHeader('content-encoding', 'gzip');
    res.setHeader('content-length', body.length);
    res.setHeader('set-cookie', 'fixture=1; Path=/');
    res.end(body);
    return;
  }
  if (req.url === '/health') {
    res.setHeader('content-type', 'application/json');
    if (process.env.PHASE8_FAIL_HEALTH === '1') {
      res.writeHead(503);
      res.end(JSON.stringify({ status: 'unhealthy' }));
      return;
    }
    res.end(JSON.stringify({ status: 'healthy' }));
    return;
  }
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.end('CloudScale Phase 4 fixture');
}).listen(3000, '0.0.0.0');
