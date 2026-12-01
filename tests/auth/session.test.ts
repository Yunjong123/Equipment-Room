import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import * as api from '../../web/src/api.ts';

const source = await readFile(new URL('../../web/src/auth.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX,
  },
}).outputText;
const member = { id: 'member-a', email: 'a@example.com', name: 'Member A', role: 'member' };

// Run the real provider and API client with controlled hooks and network replies.
// This checks response ordering, not React DOM rendering or browser cookies.
function createHarness(t) {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  api.setSession(null, '');
  globalThis.window = new EventTarget();
  const requests = [];
  globalThis.fetch = (url, init) => new Promise((resolve, reject) => {
    requests.push({ url, init, resolve, reject });
  });

  const cells = [];
  const cleanups = [];
  let cursor = 0;
  let effects = [];
  let tree;
  let cacheClears = 0;
  const client = { cancelQueries: async () => {}, clear: () => cacheClears++ };
  const react = {
    createContext: () => ({ Provider: 'provider' }),
    useContext: () => tree.props.value,
    useState(initial) {
      const index = cursor++;
      cells[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [cells[index].value, value => {
        cells[index].value = typeof value === 'function' ? value(cells[index].value) : value;
      }];
    },
    useRef(initial) {
      return cells[cursor++] ??= { current: initial };
    },
    useEffect(effect, dependencies) {
      const index = cursor++;
      if (!cells[index] || dependencies.some((value, i) => !Object.is(value, cells[index][i]))) {
        cells[index] = dependencies;
        effects.push(effect);
      }
    },
  };
  const element = (type, props) => ({ type, props });
  const modules = {
    react,
    'react/jsx-runtime': { jsx: element, jsxs: element },
    '@tanstack/react-query': { useQueryClient: () => client },
    './api': api,
  };
  const exports = {};
  vm.runInThisContext(`(function(require, exports) { ${compiled}\n})`)(name => {
    assert.ok(Object.hasOwn(modules, name), `Unexpected provider import: ${name}`);
    return modules[name];
  }, exports);

  function render() {
    cursor = 0;
    tree = exports.AuthProvider({ children: { type: 'draft-page' } });
    const pending = effects;
    effects = [];
    for (const effect of pending) {
      const cleanup = effect();
      if (cleanup) cleanups.push(cleanup);
    }
  }
  async function flush() {
    await new Promise(resolve => setImmediate(resolve));
    render();
  }
  async function respond(request, body) {
    request.resolve(new Response(JSON.stringify(body), { status: 200 }));
    await flush();
  }
  function nextRequest() {
    assert.ok(requests.length, 'Expected an outstanding request');
    return requests.shift();
  }
  function focus() {
    window.dispatchEvent(new Event('focus'));
    const request = nextRequest();
    assert.equal(request.url, '/api/auth/session');
    return request;
  }
  t.after(() => {
    for (const cleanup of cleanups) cleanup();
    globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
  });
  render();
  return {
    nextRequest, focus, respond, flush,
    accept(info) { tree.props.value.accept(info); render(); },
    get user() { return tree.props.value.user; },
    get dialogVisible() { return Boolean(tree.props.children[2]); },
    get error() { return tree.props.children[0]?.props?.children?.[0] || ''; },
    get cacheClears() { return cacheClears; },
  };
}

async function signedIn(t) {
  const app = createHarness(t);
  await app.respond(app.nextRequest(), { user: member, csrfToken: 'first-token' });
  return app;
}

async function assertCurrentToken(app, expected) {
  const write = api.post('/bookings', {});
  const request = app.nextRequest();
  await app.respond(request, { id: 'booking-a' });
  await write;
  assert.equal(request.init.headers.get('X-CSRF-Token'), expected);
}

test('an old anonymous check cannot reopen sign-in after same-account recovery', async t => {
  const app = await signedIn(t);
  await app.respond(app.focus(), { user: null, csrfToken: 'anonymous-token' });
  assert.equal(app.dialogVisible, true);
  const older = app.focus();
  app.accept({ user: member, csrfToken: 'fresh-token' });
  await app.respond(older, { user: null, csrfToken: 'anonymous-token' });
  assert.equal(app.dialogVisible, false);
  assert.equal(app.user.id, member.id);
  await assertCurrentToken(app, 'fresh-token');
});

test('an old signed-in check cannot replace a newly accepted CSRF token', async t => {
  const app = await signedIn(t);
  const older = app.focus();
  app.accept({ user: member, csrfToken: 'fresh-token' });
  await app.respond(older, { user: member, csrfToken: 'first-token' });
  await assertCurrentToken(app, 'fresh-token');
});

test('an older network failure is ignored after a newer session check succeeds', async t => {
  const app = await signedIn(t);
  const older = app.focus();
  await app.respond(app.focus(), { user: member, csrfToken: 'fresh-token' });
  older.reject(new Error('Old session request failed.'));
  await app.flush();
  assert.equal(app.error, '');
});

test('an older network failure is ignored after same-account sign-in', async t => {
  const app = await signedIn(t);
  const older = app.focus();
  app.accept({ user: member, csrfToken: 'fresh-token' });
  older.reject(new Error('Old session request failed.'));
  await app.flush();
  assert.equal(app.error, '');
});

test('current session expiry still opens sign-in without dropping the current user', async t => {
  const app = await signedIn(t);
  const clears = app.cacheClears;
  await app.respond(app.focus(), { user: null, csrfToken: 'anonymous-token' });
  assert.equal(app.dialogVisible, true);
  assert.equal(app.user.id, member.id);
  assert.equal(app.cacheClears, clears);
  await assertCurrentToken(app, 'anonymous-token');
});

test('a current session failure is shown and successful sign-in clears it', async t => {
  const app = await signedIn(t);
  app.focus().reject(new Error('Current session request failed.'));
  await app.flush();
  assert.equal(app.error, 'Current session request failed.');
  app.accept({ user: member, csrfToken: 'fresh-token' });
  assert.equal(app.error, '');
});

test('same-account sign-in does not reject an unrelated save already in flight', async t => {
  const app = await signedIn(t);
  const clears = app.cacheClears;
  const save = api.post('/bookings', {});
  const pending = app.nextRequest();
  app.accept({ user: member, csrfToken: 'fresh-token' });
  await app.respond(pending, { id: 'saved-booking' });
  assert.deepEqual(await save, { id: 'saved-booking' });
  assert.equal(app.cacheClears, clears);
});

test('an older signed-in check cannot dismiss a newer expiry result', async t => {
  const app = await signedIn(t);
  const older = app.focus();
  await app.respond(app.focus(), { user: null, csrfToken: 'anonymous-token' });
  await app.respond(older, { user: member, csrfToken: 'first-token' });
  assert.equal(app.dialogVisible, true);
  await assertCurrentToken(app, 'anonymous-token');
});
