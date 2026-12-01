import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { request, post, queryString, setSession } from '../../web/src/api.ts';

const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;
beforeEach(() => {
  setSession(null, '');
  globalThis.window = new EventTarget();
});
after(() => {
  globalThis.fetch = originalFetch;
  globalThis.window = originalWindow;
});

test(
  'query strings omit empty filters and encode values',
  () => {
    assert.equal(
      queryString({ q: 'Camera & light', category: '', page: 2, status: undefined }),
      '?q=Camera+%26+light&page=2'
    );
  }
);
test(
  'mutations carry the current CSRF token',
  async () => {
    setSession('member-a', 'csrf-a');
    globalThis.fetch = async (_url, init) => {
      assert.equal(init.headers.get('X-CSRF-Token'), 'csrf-a');
      assert.equal(init.credentials, 'same-origin');
      return new Response(JSON.stringify({ id: 'saved' }), { status: 201 });
    };
    assert.deepEqual(await post('/bookings', { test: true }), { id: 'saved' });
  }
);
test(
  'GET requests do not add a CSRF header',
  async () => {
    setSession('member-a', 'csrf-a');
    globalThis.fetch = async (_url, init) => {
      assert.equal(init.headers.has('X-CSRF-Token'), false);
      return new Response('{}');
    };
    await request('/equipment');
  }
);
test(
  '204 responses do not attempt JSON decoding',
  async () => {
    globalThis.fetch = async () => new Response(null, { status: 204 });
    assert.equal(await post('/issues/example/resolve', {}), undefined);
  }
);
test(
  'a delayed response cannot cross an account change',
  async () => {
    setSession('member-a', 'csrf-a');
    let finish;
    globalThis.fetch = () => new Promise((resolve) => {
      finish = resolve;
    });
    const pending = request('/bookings');
    setSession('member-b', 'csrf-b');
    finish(new Response(JSON.stringify({ privateData: 'member-a' })));
    await assert.rejects(pending, (error) => error.code === 'ACCOUNT_CHANGED');
  }
);
test(
  'an account change during JSON decoding also rejects the response',
  async () => {
    setSession('member-a', 'csrf-a');
    let finish;
    let begin;
    const decoding = new Promise((resolve) => {
      begin = resolve;
    });
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      json: () => {
        begin();
        return new Promise((resolve) => {
          finish = resolve;
        });
      }
    });
    const pending = request('/bookings');
    await decoding;
    setSession('member-b', 'csrf-b');
    finish({ privateData: 'member-a' });
    await assert.rejects(pending, (error) => error.code === 'ACCOUNT_CHANGED');
  }
);
test(
  'session expiry emits a reauthentication event',
  async () => {
    let expired = false;
    window.addEventListener('session-expired', () => {
      expired = true;
    });
    globalThis.fetch = async () => new Response(
      JSON.stringify({ error: { code: 'LOGIN_REQUIRED', message: 'Sign in to continue.' } }),
      { status: 401 }
    );
    await assert.rejects(request('/bookings'), (error) => error.status === 401);
    assert.equal(expired, true);
  }
);
test(
  'an incorrect password is not treated as an expired page session',
  async () => {
    let expired = false;
    window.addEventListener('session-expired', () => {
      expired = true;
    });
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'INVALID_LOGIN', message: 'Incorrect login.' } }), { status: 401 });
    await assert.rejects(post('/auth/login', {}));
    assert.equal(expired, false);
  }
);

test(
  'a CSRF rejection on save checks the session without replaying the request',
  async () => {
    setSession('member-a', 'expired-token');
    let checks = 0;
    let requests = 0;
    window.addEventListener('session-expired', () => {
      checks++;
    });
    globalThis.fetch = async () => {
      requests++;
      return new Response(JSON.stringify({ error: { code: 'CSRF_INVALID', message: 'Session changed.' } }), { status: 403 });
    };
    await assert.rejects(post('/bookings', { purpose: 'Keep this draft' }), error => error.code === 'CSRF_INVALID');
    assert.equal(checks, 1);
    assert.equal(requests, 1);
  }
);

for (const route of ['/auth/login', '/auth/register']) {
  test(
    `a stale CSRF token on ${route} also checks the session`,
    async () => {
      let checks = 0;
      window.addEventListener('session-expired', () => {
        checks++;
      });
      globalThis.fetch = async () => new Response(
        JSON.stringify({ error: { code: 'CSRF_INVALID', message: 'Session changed.' } }),
        { status: 403 }
      );
      await assert.rejects(post(route, {}), error => error.code === 'CSRF_INVALID');
      assert.equal(checks, 1);
    }
  );
}

test(
  'a permission denial does not request reauthentication',
  async () => {
    let checks = 0;
    window.addEventListener('session-expired', () => {
      checks++;
    });
    globalThis.fetch = async () => new Response(
      JSON.stringify({ error: { code: 'STAFF_REQUIRED', message: 'Staff access is required.' } }),
      { status: 403 }
    );
    await assert.rejects(post('/equipment', {}), error => error.code === 'STAFF_REQUIRED');
    assert.equal(checks, 0);
  }
);

test(
  'a late CSRF error from the previous account does not disturb the new session',
  async () => {
    setSession('member-a', 'csrf-a');
    let checks = 0;
    let finish;
    let begin;
    window.addEventListener('session-expired', () => {
      checks++;
    });
    const decoding = new Promise(resolve => {
      begin = resolve;
    });
    globalThis.fetch = async () => ({
      ok: false,
      status: 403,
      json: () => {
        begin();
        return new Promise(resolve => {
          finish = resolve;
        });
      }
    });
    const pending = post('/bookings', {});
    await decoding;
    setSession('member-b', 'csrf-b');
    finish({ error: { code: 'CSRF_INVALID', message: 'Session changed.' } });
    await assert.rejects(pending, error => error.code === 'ACCOUNT_CHANGED');
    assert.equal(checks, 0);
  }
);

test(
  'an explicit retry uses the refreshed CSRF token after a session check',
  async () => {
    setSession('member-a', 'expired-token');
    let requests = 0;
    window.addEventListener('session-expired', () => {
      setSession('member-a', 'current-token');
    });
    globalThis.fetch = async (_url, init) => {
      requests++;
      if (requests === 1) {
        return new Response(
          JSON.stringify({ error: { code: 'CSRF_INVALID', message: 'Session changed.' } }),
          { status: 403 }
        );
      }
      assert.equal(init.headers.get('X-CSRF-Token'), 'current-token');
      return new Response(JSON.stringify({ id: 'saved-once' }), { status: 201 });
    };
    const draft = { purpose: 'Keep this draft' };
    await assert.rejects(post('/bookings', draft), error => error.code === 'CSRF_INVALID');
    assert.equal(requests, 1);
    assert.deepEqual(await post('/bookings', draft), { id: 'saved-once' });
    assert.equal(requests, 2);
  }
);
