const http = require('node:http');
const { createDockerClient } = require('/app/apps/worker/docker-client');

const testRun = process.env.CLOUDSCALE_TEST_RUN || '';
if (!/^cloudscale-phase4-[a-f0-9]{12}$/.test(testRun)) {
  throw new Error('phase4-docker-probe requires an isolated CLOUDSCALE_TEST_RUN identifier');
}

const docker = createDockerClient();

function isScopedToRun(labels) {
  return Boolean(
    labels &&
    (labels['cloudscale.testRun'] === testRun || labels['com.docker.compose.project'] === testRun)
  );
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 65536) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/health') {
      return send(res, 200, { ok: true });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    const body = await readJson(req);

    if (req.url === '/inspect-container') {
      if (typeof body.id !== 'string' || !body.id) return send(res, 400, { error: 'Invalid container id' });
      const info = await docker.getContainer(body.id).inspect();
      if (!isScopedToRun(info.Config?.Labels)) return send(res, 403, { error: 'Out of test run scope' });
      return send(res, 200, info);
    }

    if (req.url === '/inspect-image') {
      if (typeof body.id !== 'string' || !body.id) return send(res, 400, { error: 'Invalid image id' });
      const info = await docker.getImage(body.id).inspect();
      if (info.Config?.Labels?.['cloudscale.testRun'] !== testRun) {
        return send(res, 403, { error: 'Out of test run scope' });
      }
      return send(res, 200, info);
    }

    if (req.url === '/list-containers') {
      const requested = Array.isArray(body.label) ? body.label : [];
      const hasRunScope = requested.some(
        (entry) => entry === `cloudscale.testRun=${testRun}` || entry === `com.docker.compose.project=${testRun}`
      );
      if (!hasRunScope) return send(res, 403, { error: 'Missing test run label filter' });
      const list = await docker.listContainers({
        all: Boolean(body.all),
        filters: { label: requested },
      });
      return send(res, 200, list);
    }

    if (req.url === '/container-action') {
      if (typeof body.id !== 'string' || !body.id) return send(res, 400, { error: 'Invalid container id' });
      const container = docker.getContainer(body.id);
      const info = await container.inspect();
      const labels = info.Config?.Labels || {};
      if (labels['com.docker.compose.project'] !== testRun || !['worker', 'redis'].includes(labels['com.docker.compose.service'])) {
        return send(res, 403, { error: 'Action restricted to isolated worker or redis service' });
      }
      if (body.action === 'kill') {
        await container.kill({ signal: body.signal || 'SIGKILL' });
      } else if (body.action === 'wait') {
        await container.wait();
      } else if (body.action === 'start') {
        await container.start();
      } else if (body.action === 'stop') {
        await container.stop();
      } else {
        return send(res, 400, { error: 'Unsupported action' });
      }
      return send(res, 200, { ok: true });
    }

    return send(res, 404, { error: 'Not found' });
  } catch (error) {
    const status = error && typeof error === 'object' && Number.isInteger(error.statusCode) ? error.statusCode : 500;
    return send(res, status, { error: error?.message || 'Probe error', statusCode: status });
  }
});

server.listen(8026, '0.0.0.0', () => {
  console.log('Test-only Docker probe listening for run', testRun);
});
