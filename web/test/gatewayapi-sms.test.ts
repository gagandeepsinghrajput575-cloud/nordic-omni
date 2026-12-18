import assert from 'node:assert/strict';
import test from 'node:test';
import { submitGatewaySms } from '../src/lib/gatewayapi-sms';

test('GatewayAPI submits a Danish number and returns the carrier message ID', async t => {
  const fetchStub = t.mock.method(globalThis, 'fetch', async () => Response.json({ msg_id: 'test-id' }));
  assert.equal(await submitGatewaySms('dummy', 'ScalixElite', '+4512345678', 'Demo'), 'test-id');
  const [url, options] = fetchStub.mock.calls[0].arguments as unknown as [string, RequestInit];
  assert.equal(url, 'https://messaging.gatewayapi.com/mobile/single');
  assert.deepEqual(options.headers, { Authorization: 'Token dummy', 'Content-Type': 'application/json' });
  assert.deepEqual(JSON.parse(String(options.body)), { sender: 'ScalixElite', recipient: 4512345678, message: 'Demo' });
});

test('GatewayAPI refuses invalid configuration without making a request', async t => {
  const fetchStub = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await assert.rejects(submitGatewaySms('', 'ScalixElite', '+4512345678', 'Demo'), /requires/);
  assert.equal(fetchStub.mock.callCount(), 0);
});

test('GatewayAPI rejects carrier errors and missing acknowledgments', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  await assert.rejects(submitGatewaySms('dummy', 'ScalixElite', '+4512345678', 'Demo'), /HTTP 403/);
  t.mock.restoreAll();
  t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await assert.rejects(submitGatewaySms('dummy', 'ScalixElite', '+4512345678', 'Demo'), /message ID/);
});
