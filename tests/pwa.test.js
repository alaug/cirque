const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

function setup({ failInstall = false } = {}) {
  const scope = 'https://example.com/cirque/';
  const handlers = new Map(), entries = new Map(), deleted = [], fetched = [];
  let claimed = false;
  const cache = {
    async addAll(urls) {
      if (failInstall) throw new Error('Offline');
      for (const url of urls) {
        const file = url.slice(scope.length) || 'index.html';
        entries.set(url, fs.readFileSync(path.join(root, file)));
      }
    },
    async match(url) { return entries.get(url); }
  };
  vm.runInNewContext(source, {
    URL,
    self: {
      registration: { scope },
      clients: { async claim() { claimed = true; } },
      addEventListener(name, handler) { handlers.set(name, handler); }
    },
    caches: {
      async open() { return cache; },
      async keys() {
        return [`cirque-${scope}-v0`, `cirque-${scope}-v1`, `cirque-${scope}-v2`, 'other-app', 'cirque-https://example.com/other/-v0'];
      },
      async delete(key) { deleted.push(key); }
    },
    async fetch(request) { fetched.push(request.url); return 'network'; }
  });
  return {
    scope, entries, deleted, fetched,
    claimed: () => claimed,
    async dispatch(name) {
      let work;
      handlers.get(name)({ waitUntil(promise) { work = promise; } });
      await work;
    },
    request(url, mode = 'cors', method = 'GET') {
      let response;
      handlers.get('fetch')({
        request: { url, mode, method },
        respondWith(promise) { response = promise; }
      });
      return response;
    }
  };
}

test('manifest installs from a subdirectory with correctly sized PNG icons', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /<link rel="manifest" href="manifest.webmanifest">/);
  assert.match(html, /<script defer src="pwa.js"><\/script>/);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
  const base = 'https://example.com/cirque/manifest.webmanifest';
  assert.equal(new URL(manifest.start_url, base).href, 'https://example.com/cirque/');
  assert.equal(new URL(manifest.scope, base).href, 'https://example.com/cirque/');
  assert.equal(manifest.display, 'standalone');
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(icon => icon.sizes === `${size}x${size}`);
    assert.ok(icon);
    const png = fs.readFileSync(path.join(root, icon.src));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});

test('installation caches the shell and serves offline navigation and both themes', async () => {
  const app = setup();
  await app.dispatch('install');
  const index = app.entries.get(`${app.scope}index.html`);
  assert.equal(await app.request(`${app.scope}?source=installed#play`, 'navigate'), index);
  assert.equal(await app.request(`${app.scope}index.html#stats`, 'navigate'), index);
  for (const file of ['style.css', 'game.js', 'pwa.js', 'cirque-spiral.svg', 'cirque-spiral-neon-icon.svg']) {
    assert.ok(await app.request(`${app.scope}${file}`));
  }
  assert.deepEqual(app.fetched, []);
});

test('activation deletes only outdated caches in this deployment and claims clients', async () => {
  const app = setup();
  await app.dispatch('activate');
  assert.deepEqual(app.deleted, [`cirque-${app.scope}-v0`, `cirque-${app.scope}-v1`]);
  assert.equal(app.claimed(), true);
});

test('unrelated requests are untouched and missing cached assets use the network', async () => {
  const app = setup();
  await app.dispatch('install');
  assert.equal(app.request('https://hexa.alaug.com/apple-touch-icon.png'), undefined);
  assert.equal(app.request('https://example.com/another/'), undefined);
  assert.equal(app.request(`${app.scope}unknown.png`), undefined);
  assert.equal(app.request(`${app.scope}game.js`, 'cors', 'POST'), undefined);
  app.entries.delete(`${app.scope}game.js`);
  assert.equal(await app.request(`${app.scope}game.js`), 'network');
  assert.deepEqual(app.fetched, [`${app.scope}game.js`]);
});

test('a failed precache rejects installation', async () => {
  const app = setup({ failInstall: true });
  await assert.rejects(app.dispatch('install'), /Offline/);
  assert.equal(app.claimed(), false);
});

test('registration is secure-context only and reports failures without affecting gameplay', async () => {
  const registration = fs.readFileSync(path.join(root, 'pwa.js'), 'utf8');
  const calls = [], errors = [];
  const context = {
    navigator: { serviceWorker: { register(url) { calls.push(url); return Promise.reject(new Error('Registration failed')); } } },
    window: { isSecureContext: true },
    location: { protocol: 'https:' },
    console: { error(...args) { errors.push(args); } }
  };
  vm.runInNewContext(registration, context);
  await Promise.resolve();
  assert.deepEqual(calls, ['sw.js']);
  assert.equal(errors.length, 1);
  context.location.protocol = 'file:';
  vm.runInNewContext(registration, context);
  context.location.protocol = 'http:';
  context.window.isSecureContext = false;
  vm.runInNewContext(registration, context);
  assert.equal(calls.length, 1);
});
