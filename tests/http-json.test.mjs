import { describe, expect, test } from 'bun:test';
import { readBoundedJson } from '../src/network/adapters/http-json.ts';

describe('bounded upstream JSON reader', () => {
  test('parses valid JSON within the byte budget', async () => {
    await expect(readBoundedJson(Response.json({ ok: true }), 128)).resolves.toEqual({ ok: true });
  });

  test('rejects a declared oversized response before reading it', async () => {
    const response = new Response('{"ok":true}', { headers: { 'content-length': '2048' } });
    await expect(readBoundedJson(response, 64)).rejects.toThrow('size limit');
  });

  test('rejects a streamed response that exceeds the byte budget', async () => {
    const response = new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(40));
        controller.enqueue(new Uint8Array(40));
        controller.close();
      },
    }));
    await expect(readBoundedJson(response, 64)).rejects.toThrow('size limit');
  });

  test('rejects malformed UTF-8 and malformed JSON without returning partial data', async () => {
    await expect(readBoundedJson(new Response('{bad json}'), 64)).rejects.toThrow('valid JSON');
    await expect(readBoundedJson(new Response(new Uint8Array([0xff, 0xfe])), 64)).rejects.toThrow('valid JSON');
  });

  test('rejects invalid size limits', async () => {
    await expect(readBoundedJson(Response.json({}), 0)).rejects.toThrow('size limit');
  });
});
