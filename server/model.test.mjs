import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { localModel } from './model.mjs';

async function withMockApi(handler, fn) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
    await handler(req, body, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    return await fn(`http://127.0.0.1:${port}/v1`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('未配置 AI_API_* 和 JOEY_GGUF 时静默关闭', () => {
  const model = localModel({});
  assert.equal(model.enabled(), false);
  const partial = localModel({ AI_API_BASE_URL: 'http://127.0.0.1:11434/v1' });
  assert.equal(partial.enabled(), false);
});

test('配置 AI_API_BASE_URL + AI_MODEL 时直连 /chat/completions 并兼容 json_object 与 json_schema', async () => {
  const seen = [];
  await withMockApi(async (req, body, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization, body });
    if (body.response_format?.type === 'json_schema') {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'json_schema unsupported' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const content = body.response_format?.type === 'json_object'
      ? '```json\n{"quote":"Q1","ask":"现状"}\n```'
      : ' [0, 1] ';
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  }, async (baseUrl) => {
    const model = localModel({
      AI_API_BASE_URL: baseUrl + '/',
      AI_API_KEY: 'ollama-local',
      AI_MODEL: 'qwen3:8b',
      JOEY_GGUF: '/nonexistent/model.gguf',
    });
    assert.equal(model.enabled(), true);

    const text = await model.complete('选下标', ['第一句', '第二句'], 40);
    assert.equal(text, '[0, 1]');
    assert.equal(seen[0].url, '/v1/chat/completions');
    assert.equal(seen[0].auth, 'Bearer ollama-local');
    assert.equal(seen[0].body.model, 'qwen3:8b');
    assert.equal(seen[0].body.response_format, undefined);

    const structured = await model.organize('返回 JSON', { topic: '测试' }, 80, {
      type: 'object',
      properties: { quote: { type: 'string' }, ask: { type: 'string' } },
      required: ['quote', 'ask'],
    });
    assert.deepEqual(structured, { quote: 'Q1', ask: '现状' });
    assert.equal(seen[1].body.response_format.type, 'json_schema');
    assert.equal(seen[2].body.response_format.type, 'json_object');
    model.stop();
  });
});
