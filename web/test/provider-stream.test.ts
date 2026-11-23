import test from 'node:test';
import assert from 'node:assert/strict';
import { createOpenAICompatibleClient } from '../src/lib/ai/openai-client';

test('streams text from CRLF event frames across network chunks', async (t) => {
  const wire = 'data: {"choices":[{"delta":{"content":"Hej"}}]}\r\n\r\ndata: [DONE]\r\n\r\n';
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(controller) {
      for (const byte of new TextEncoder().encode(wire)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  })));
  const client = createOpenAICompatibleClient({ baseURL: 'https://example.invalid', apiKey: '', model: 'fixture' });
  let answer = '';
  for await (const event of client.streamChat({ messages: [] })) {
    if (event.type === 'text') answer += event.text;
  }
  assert.equal(answer, 'Hej');
});
