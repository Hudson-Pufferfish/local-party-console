import { expect, test } from 'vitest';
import { startRelay } from './index.ts';

test('GET /favicon.ico returns 204 No Content', async () => {
  const relay = await startRelay();
  try {
    const response = await fetch(`http://127.0.0.1:${relay.port}/favicon.ico`);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  } finally {
    await relay.close();
  }
});
