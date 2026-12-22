import { createHash, randomBytes } from 'node:crypto';
import { rounds } from './interview.mjs';
import { localModel, nextReply } from './model.mjs';
import { inbox, settings, retentionDays } from './storage.mjs';

const ttl = 2 * 60 * 60 * 1000;
const pairingTtl = 15 * 60 * 1000;
const ticket = () => randomBytes(32).toString('hex');
export function bookingPage(raw) {
  if (!raw) return null;
  const u = new URL(raw);
  if (u.protocol === 'https:' && !u.username && !u.password && !u.port && u.pathname !== '/') {
    if (u.hostname === 'calendar.app.google' ||
        (u.hostname === 'calendar.google.com' && u.pathname.includes('/appointments/'))) {
      return { provider: 'Google 日历', url: u.href };
    }
    if (/(^|\.)feishu\.cn$/u.test(u.hostname)) return { provider: '飞书日历', url: u.href };
  }
  throw Error('JOEY_BOOKING_URL 应为 Google 日历或飞书日历的 HTTPS 预约页。');
}

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function check(condition, message, status = 400) {
  if (!condition) throw new RequestError(status, message);
}
function input(value, min, max, label) {
  const text = typeof value === 'string' ? value.trim() : '';
  check(text.length >= min && text.length <= max, label + '需要 ' + min + ' 至 ' + max + ' 个字符。');
  return text;
}
function contact(data) {
  const name = input(data.name, 1, 60, '称呼');
  const email = input(data.email, 5, 254, '邮箱');
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email), '请填写有效邮箱。');
  return { name, email };
}
async function body(req) {
  check(req.headers['content-type']?.split(';')[0] === 'application/json', '需要 JSON 请求。', 415);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    check(size <= 65536, '文字太长了，请选取要点。', 413);
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* Respond without echoing the input. */ }
  throw new RequestError(400, '内容格式有误。');
}

export function createTalkApi(env = settings(), model = localModel(env), {demo=false}={}) {
  const box = inbox(env);
  const appointment = bookingPage(env.JOEY_BOOKING_URL);
  const sessions = new Map();
  const delegates = new Map();
  function release(s) {
    if (!s.delegate) return;
    delegates.delete(s.delegate.token);
    delete s.delegate;
  }
  function issueGrant(s, limit) {
    limit.pairs = (limit.pairs ?? 0) + 1;
    check(limit.pairs <= 6, '创建太频繁，请稍后再试。', 429);
    s.delegate = {
      token: ticket(),
      expires: Math.min(s.expires, Date.now() + pairingTtl),
      ...(s.project ? { index: s.turns.length } : {}),
    };
    delegates.set(s.delegate.token, s);
  }
  const limits = new Map();
  let active = 0;
  function prune() {
    const now = Date.now();
    for (const [k, s] of sessions) {
      if (s.expires <= now || s.delegate?.expires <= now) {
        release(s);
        if (!s.project || s.expires <= now) sessions.delete(k);
      }
    }
    for (const [k, item] of limits) if (item.until <= now) limits.delete(k);
  }
  const clean = setInterval(prune, 60000);
  const expire = () => {
    try { box.entries(); } catch { console.error('收件箱无法清理，请检查私有目录权限。'); }
  };
  expire();
  const housekeeping = setInterval(expire, 3600000);
  clean.unref();
  housekeeping.unref();

  function view(s) {
    return { ...(s.delegate ? { delegate: s.delegate } : {}), project: s.project, turns: s.turns, question: s.question, brief: s.brief,
      source: s.source, shared: s.shared, booking: s.brief ? appointment : null };
  }
  async function ask(project, turns) {
    check(active < 2, '现在有其他人正在对话，请稍后再试。', 429);
    active++;
    try {
      const result = await nextReply(model, project, turns);
      const done = turns.length === rounds.length;
      return { source: result.source, question: done ? '' : result.text, brief: done ? result.text : '' };
    } finally { active--; }
  }
  async function advance(s, data, grant) {
    const first = !s.project;
    const project = first ? input(data.project, 5, 10000, '开场介绍') : s.project;
    if (!first && data.project === project && !s.turns.length) return;
    const answer = first ? '' : input(data.answer, 1, 1200, '回答');
    if (!first && data.index === s.turns.length - 1 && s.turns.at(-1)?.answer === answer) return;
    check(!s.pending && (first || (s.question && data.index === s.turns.length)), '对话已更新，请刷新查看。', 409);
    s.pending = true;
    try {
      const turns = first ? [] : [...s.turns, { question: s.question, source: s.source, answer }];
      const result = await ask(project, turns);
      if (grant) check(s.delegate === grant && grant.expires > Date.now(), '代聊已结束。', 410);
      Object.assign(s, result, { project, turns });
      if (s.brief) release(s);
    } finally { s.pending = false; }
  }
  async function dispatch(req, action) {
    const origin = req.headers.origin;
    check(!origin || origin === 'http://' + req.headers.host || origin === 'https://' + req.headers.host,
      '请在本站打开对话。', 403);
    check(!['cross-site','same-site'].includes(req.headers['sec-fetch-site']), '请在本站打开对话。', 403);
    if (action === 'status' && req.method === 'GET') {
      return { rounds: rounds.length, model: model.enabled(), ...(demo?{demo:true}:{}), retentionDays, introductions: true, pairing: true, handoff: true, bookingOpen: !!appointment };
    }
    check(['session', 'start', 'answer', 'share', 'end', 'introduce', 'pair', 'agent', 'takeover'].includes(action), '页面不存在。', 404);
    check(req.method === 'POST', '请求方式有误。', 405);
    const key = env.JOEY_TRUST_PROXY === '1' && req.headers['x-real-ip'] || req.socket.remoteAddress;
    const record = limits.get(key);
    const limit = record && record.until > Date.now() ? record : { count: 0, until: Date.now() + 60000 };
    limits.set(key, limit);
    if (action === 'session') {
      limit.reads = (limit.reads ?? 0) + 1;
      check(limit.reads <= 150, '查询过于频繁，请稍后再试。', 429);
    } else check(++limit.count <= 45, '操作过于频繁，请稍后再试。', 429);
    const data = await body(req);
    if (action === 'introduce') {
      check(data.consent === true, '请先确认同意保存这封信。', 403);
      const { name, email } = contact(data);
      const brief = input(data.letter, 5, 2000, '来信');
      // A retry after a dropped response should not create another letter.
      const digest = createHash('sha256').update(JSON.stringify([name, email, brief])).digest('hex');
      limit.letters ??= new Set();
      if (!limit.letters.has(digest)) {
        check(limit.letters.size < 3, '来信过于频繁，请稍后再试。', 429);
        box.add({ name, email, brief, kind: 'community' });
        limit.letters.add(digest);
      }
      return { received: true };
    }
    if (action === 'start' || (action === 'pair' && !req.headers.authorization && data.index === undefined)) {
      check(sessions.size < 400, '对话较多，请稍候。', 503);
      const token = ticket();
      const session = { project: '', turns: [], brief: '', question: '', expires: Date.now() + ttl };
      if (action === 'pair') issueGrant(session, limit);
      else await advance(session, data);
      sessions.set(token, session);
      return { token, ...view(session) };
    }

    const token = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/u)?.[1];
    if (action === 'agent') {
      // The delegate can take a turn but never read the owner's session, save a brief or book.
      const s = delegates.get(token);
      check(s?.delegate?.expires > Date.now(), '代聊已结束或授权无效。', 410);
      // A mid-conversation grant cannot replay the introduction or earlier answers.
      if (s.delegate.index !== undefined) {
        check(data.project === undefined && Number.isInteger(data.index) && data.index >= s.delegate.index, '请回答当前问题。', 409);
      }
      await advance(s, data, s.delegate);
      return s.brief ? { done: true } : { done: false, index: s.turns.length, question: s.question, source: s.source };
    }
    const s = sessions.get(token);
    check(s && s.expires > Date.now(), '这次对话已过期，请重新开始。', 410);
    if (action === 'end') { release(s); sessions.delete(token); return { ended: true }; }
    if (action === 'takeover' || s.delegate?.expires <= Date.now()) {
      release(s);
      if (!s.project) { sessions.delete(token); return { ended: true }; }
    }
    check(!s.delegate || action === 'session', '请先结束代聊。', 409);
    if (action === 'pair') {
      check(s.question && !s.pending && data.index === s.turns.length, '对话已更新，请刷新查看。', 409);
      issueGrant(s, limit);
    }
    if (action === 'answer') await advance(s, data);
    if (action === 'share' && !s.shared) {
      check(s.brief && data.consent === true, '请先完成对话，确认后再留下摘要。', 403);
      const { name, email } = contact(data);
      const brief = input(data.brief, 1, 3000, '摘要');
      s.shared = box.add({ name, email, brief });
      s.brief = brief;
    }
    return view(s);
  }
  async function handle(req, res, next) {
    if (!req.url.startsWith('/api/talk/')) return next();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const result = await dispatch(req, req.url.slice('/api/talk/'.length));
      res.end(JSON.stringify(result));
    } catch (err) {
      res.statusCode = err instanceof RequestError ? err.status : 500;
      res.end(JSON.stringify({ error: err instanceof RequestError ? err.message : '暂时无法处理，请稍后再试。' }));
    }
  }
  function close() {
    clearInterval(clean); clearInterval(housekeeping);
    sessions.clear(); delegates.clear(); model.stop();
  }
  return { handle, close };
}
