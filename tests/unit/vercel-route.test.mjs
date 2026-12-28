import assert from 'node:assert/strict';
import { test } from 'node:test';
import { restoreApiUrl } from '../../server/vercel-route.ts';

test('Vercel wildcard restores API path while retaining request filters', () => {
  assert.equal(
    restoreApiUrl('/api/index?apiPath=equipment%2F123%2Fphotos&page=2'),
    '/api/equipment/123/photos?page=2',
  );
  assert.equal(restoreApiUrl('/api/health?apiPath=health'), '/api/health');
  assert.equal(restoreApiUrl('/api/health'), '/api/health');
});
