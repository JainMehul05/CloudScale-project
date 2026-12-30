// Loaded only by the isolated Docker test runner.
const { generateKeyPairSync } = require('node:crypto');
const { readFileSync, appendFileSync } = require('node:fs');

process.env.GITHUB_APP_ID = '77';
process.env.GITHUB_APP_PRIVATE_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
  .export({ format: 'pem', type: 'pkcs8' });
process.env.GITHUB_INSTALLATION_GRANTS = '{"phase5-owner":["101"]}';
const repository = { id: 202, full_name: 'JainMehul05/cloudscale-phase4-fixture', default_branch: 'main' };
const transport = globalThis.fetch;
const statePath = '/fixtures/github-state.json';

globalThis.fetch = async (input, options) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (['1', 'browser'].includes(process.env.CLOUDSCALE_PHASE8_FIXTURE) && url.origin === 'http://host.docker.internal:11434' &&
      JSON.parse(readFileSync(statePath, 'utf8')).ollamaUnavailable) return new Response(null, { status: 503 });
  if (url.origin !== 'https://api.github.com') return transport(input, options);
  const state = JSON.parse(readFileSync(statePath, 'utf8'));
  const path = url.pathname;
  const auth = new Headers(options?.headers).get('authorization');
  if (path === '/app/installations/101/access_tokens') {
    if (!auth?.startsWith('Bearer eyJ') || !state.access) return Response.json({}, { status: 404 });
    const { repository_ids, permissions } = JSON.parse(options.body);
    if (repository_ids && (repository_ids.length !== 1 || repository_ids[0] !== repository.id)) {
      return Response.json({}, { status: 422 });
    }
    return Response.json({ token: `fixture-${Object.keys(permissions).join('-')}` });
  }
  if (!auth?.startsWith('Bearer fixture-')) return Response.json({}, { status: 401 });
  if (path === '/installation/repositories') return Response.json({ repositories: [repository], total_count: 1 });
  if (path === '/repositories/202') return Response.json(repository);
  const prefix = '/repos/' + repository.full_name;
  if (path.startsWith(prefix + '/git/commits/') && auth === 'Bearer fixture-contents') {
    const sha = path.slice((prefix + '/git/commits/').length);
    if (!state.revisions?.includes(sha)) return Response.json({}, { status: 404 });
    return Response.json({ sha });
  }
  if (path === prefix + '/branches/main') return Response.json({ name: 'main' });
  if (path === prefix + '/git/ref/heads/main') {
    if (state.unavailable) return Response.json({}, { status: 503 });
    return Response.json({ ref: 'refs/heads/main', object: { sha: state.tip } });
  }
  if (path.startsWith(prefix + '/pulls/')) {
    const number = Number(path.split('/').at(-1));
    const pull = state.pulls[number];
    if (!pull) return Response.json({}, { status: 404 });
    return Response.json({
      number, state: pull.state, base: { repo: { id: repository.id } },
      head: { ref: 'preview', sha: pull.sha, repo: { id: pull.fork ? 303 : repository.id } },
    });
  }
  if (path.startsWith(prefix + '/statuses/') && auth === 'Bearer fixture-statuses') {
    if (state.statusUnavailable) return Response.json({}, { status: 503 });
    appendFileSync('/fixtures/github-status.log', JSON.stringify({
      commit: path.split('/').at(-1), ...JSON.parse(options.body),
    }) + '\n');
    return Response.json({}, { status: 201 });
  }
  return Response.json({}, { status: 404 });
};
