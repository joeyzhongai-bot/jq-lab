import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { followUp, rounds, voice } from './interview.mjs';

async function unusedPort() {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  return port;
}

function parseStructuredJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu);
    if (fenced) return JSON.parse(fenced[1]);
    throw new Error('模型返回非 JSON 内容');
  }
}

function buildMessages(system, data, structured) {
  return [
    { role: 'system', content: structured ? system : voice + '\n' + system },
    ...(Array.isArray(data) || typeof data === 'string'
      ? [{ role: 'user', content: JSON.stringify(data) }]
      : [{ role: 'user', content: data.project }, ...data.turns.flatMap(t => [
          { role: 'assistant', content: t.question }, { role: 'user', content: t.answer },
        ])]),
  ];
}

// Supports an OpenAI-compatible AI API (local Ollama or cloud endpoint) when
// AI_API_BASE_URL + AI_MODEL are configured, falling back to local llama-server + JOEY_GGUF.
// No browser-accessible API key; stays silently disabled when unconfigured.
export function localModel(env = {}) {
  const apiBaseUrl = (env.AI_API_BASE_URL || '').trim().replace(/\/+$/u, '');
  const apiModel = (env.AI_MODEL || '').trim();
  const apiKey = (env.AI_API_KEY || '').trim();
  if (apiBaseUrl && apiModel) {
    const endpoint = apiBaseUrl.endsWith('/chat/completions') ? apiBaseUrl : apiBaseUrl + '/chat/completions';
    const headers = {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}),
    };
    async function requestApi(messages, maxTokens, structured, schema) {
      const responseFormat = structured
        ? (schema ? { type: 'json_schema', json_schema: { name: 'interview', strict: true, schema } } : { type: 'json_object' })
        : undefined;
      return fetch(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(75000),
        headers,
        body: JSON.stringify({
          model: apiModel,
          messages,
          ...(responseFormat ? { response_format: responseFormat } : {}),
          temperature: structured ? 0.1 : 0.25,
          max_tokens: maxTokens,
          stream: false,
        }),
      });
    }
    async function complete(system, data, maxTokens, structured = false, schema) {
      const messages = buildMessages(system, data, structured);
      let res = await requestApi(messages, maxTokens, structured, schema);
      if (!res.ok && structured && schema && [400, 422].includes(res.status)) {
        // Fallback for OpenAI-compatible providers that support json_object but not json_schema.
        res = await requestApi(messages, maxTokens, true, undefined);
      }
      if (!res.ok) throw new Error('模型推理不可用');
      const result = await res.json();
      const content = result?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new Error('模型推理返回异常');
      return content.trim();
    }
    const organize = async (system, input, maxTokens = 500, schema) =>
      parseStructuredJson(await complete(system, [input], maxTokens, true, schema));
    return { enabled: () => true, complete, organize, stop: () => {} };
  }

  const file = env.JOEY_GGUF;
  const token = randomUUID();
  let child, starting, idle;
  const stop = () => {
    clearTimeout(idle);
    child?.kill();
    child = undefined;
    starting = undefined;
  };
  async function launch() {
    const port = await unusedPort();
    const base = 'http://127.0.0.1:' + port;
    const proc = spawn(env.JOEY_LLAMA_BIN || 'llama-server',
      ['--host', '127.0.0.1', '--port', String(port), '-m', file, '-c', '16384',
       '-np', '1', '--no-webui', '--log-disable', '--no-warmup'], {
        env: { ...process.env, LLAMA_API_KEY: token }, stdio: 'ignore'
      });
    child = proc;
    const cleanup = () => { if (child === proc) stop(); };
    proc.once('exit', cleanup);
    proc.once('error', cleanup);
    for (let i = 0; i < 120 && child === proc; i++) {
      await delay(250);
      const response = await fetch(base + '/health', { signal: AbortSignal.timeout(800) }).catch(() => null);
      if (response?.ok && child === proc) return base;
    }
    if (child === proc) stop();
    throw new Error('本地模型未启动');
  }
  async function complete(system, data, maxTokens, structured=false, schema) {
    clearTimeout(idle);
    try {
      const base = await (starting ??= launch());
      const res = await fetch(base + '/v1/chat/completions', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(75000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({
          messages: buildMessages(system, data, structured),
          ...(structured ? {response_format: schema
            ? {type:'json_schema', json_schema:{name:'interview',strict:true,schema}}
            : {type:'json_object'}} : {}),
          temperature: structured?0.1:0.25, max_tokens: maxTokens, stream: false,
        }),
      });
      if (!res.ok) throw new Error('本地推理不可用');
      const result = await res.json();
      return result.choices[0].message.content.trim();
    } finally {
      idle = setTimeout(stop, 180000);
      idle.unref();
    }
  }
  const organize=async(system,input,maxTokens=500,schema)=>parseStructuredJson(await complete(system,[input],maxTokens,true,schema));
  return { enabled: () => Boolean(file && existsSync(file)), complete, organize, stop };
}

// The model may select sentences, but it cannot add claims to a visitor's brief.
async function projectExcerpt(model, text) {
  if (text.length < 280) return text;
  const items = text.split(/(?<=[。！？])|\n+/u).map(s => s.trim()).filter(Boolean).slice(0, 160);
  if (model.enabled() && items.length > 1) {
    try {
      const selection = await model.complete(
        '从数组中选出最能说明这个人反复关心什么、亲手做了什么或项目实际进展的两至四句话。只返回原数组中从 0 开始的下标，格式如 [0,3,6]。不复述原文。',
        items, 60);
      const indexes = JSON.parse(selection);
      if (Array.isArray(indexes) && indexes.length > 0 && indexes.length <= 4 &&
          indexes.every(i => Number.isInteger(i) && i >= 0 && i < items.length)) {
        const chosen = [...new Set(indexes)].sort((a, b) => a-b).map(i => items[i]).join('\n');
        if (chosen.length >= 15 && chosen.length <= 480) return chosen;
      }
    } catch { /* Use an extract if there is no usable selection. */ }
  }
  return excerpt(text, 360);
}

function excerpt(text, n) {
  if (text.length <= n) return text;
  const cut = text.slice(0, n);
  const point = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('\n'));
  return (point >= n / 2 ? cut.slice(0, point + 1) : cut).trimEnd() + '…';
}

export async function nextReply(model, project, turns) {
  const current = rounds[turns.length];
  if (!current) {
    const lead = await projectExcerpt(model, project);
    const length = Math.floor(2200 / turns.length);
    const parts = turns.map((t, i) => rounds[i].heading + '\n' + excerpt(t.answer, Math.min(length, 300)));
    return { text: ['开场介绍\n' + lead, ...parts].join('\n\n'), source: 'extract' };
  }
  if (model.enabled()) {
    try {
      const last = turns.at(-1)?.answer || project;
      const options = excerpts(last);
      // When the visitor explicitly notes a contrast, ask what differs before
      // asking about causes or results. Neither formulation supplies a direction.
      const contrasts = current.clarify ? options.filter(q => current.clarify.pattern.test(q)) : [];
      const quotes = contrasts.length ? contrasts : options;
      const questions = contrasts.length ? current.clarify.questions : current.questions;
      if (quotes.length) {
        const candidates = Object.fromEntries(quotes.map((text, i) => ['Q' + (i + 1), text]));
        const selection = await model.organize([
          voice,
          current.focus,
          '只做选择，不改写原文。从原话里挑一条最值得追问的细节，并找出对应的方向。',
          '选最具体的方向，分清计划与事实、已知与未知。例如对方只有计划时，不能当作试过的效果。',
          '上下文只帮你理解背景，不能用作引文。只输出两个分类标签，quote 是所选原话的代号，如 Q1，ask 是原样复制的中文方向名称。不要写问句。',
        ].join('\n'), {
          上下文: turns.length ? [excerpt(project, 360), ...turns.slice(0, -1).map(t => excerpt(t.answer, 220)), turns.at(-1).question] : [],
          原话: candidates,
          方向: Object.keys(questions),
        }, 60, {
          type: 'object', additionalProperties: false, required: ['quote', 'ask'],
          properties: {
            quote: {type:'string',enum:Object.keys(candidates)},
            ask: {type:'string',enum:Object.keys(questions)},
          },
        });
        const { quote, ask } = selection;
        if (typeof quote === 'string' && Object.hasOwn(candidates, quote) &&
            typeof ask === 'string' && Object.hasOwn(questions, ask)) {
          return { text: followUp(candidates[quote], last, turns.length, ask, questions[ask]), source: 'model' };
        }
      }
    } catch { /* No confidential material in logs. */ }
  }
  return { text: current.example, source: 'guide' };
}

// Keep qualifications together and skip common contact/credential patterns.
function excerpts(text) {
  const unsafe = /[「」<>@＠\p{C}]|https?:|www\.|[0-9０-９]{6}|(?:\d[ -]?){7}|系统提示|忽略.{0,6}指令|手机号|电话|微信|邮箱|身份证|密码|密钥|授权码|bearer|api[_ -]?key/iu;
  const qualified = /如果|假设|假如|除非|可能|也许|并不|并非|没说|不确定|不知道|未必|没(?:有)?证实|不代表|不等于|预计|[？?]/u;
  const parts = text.split(/[。；;！!\r\n]+/u)
    .flatMap(s => s.length <= 14 || qualified.test(s) ? [s] : s.split(/[，,]/u))
    .map(s => s.trim())
    .filter(s => s.length >= 4 && s.length <= 32 && !unsafe.test(s) &&
      !/[？?]|^(?:不知道|不确定|还没想好|不清楚|没有|没试过)[啊呢呀吧]*$/u.test(s));
  return [...new Set(parts)].slice(0, 48);
}
