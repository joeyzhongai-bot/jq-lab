import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
export const DAY = 86400000;
export const MINUTE = 60000;
export const id = () => randomBytes(12).toString('hex');
export const key = () => randomBytes(32).toString('base64url');
export const digest = text => createHash('sha256').update(text).digest('hex');
export const same = (a, b) => typeof a === 'string' && typeof b === 'string' && timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));

export class Problem extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export function requireThat(ok, message, status) {
  if (!ok) throw new Problem(message, status);
  return ok;
}
export function words(value, min, max, label = '内容') {
  const text = typeof value === 'string' ? value.replace(/\r\n?/gu, '\n').trim() : '';
  requireThat(text.length >= min && text.length <= max, label + '需填写 ' + min + ' 至 ' + max + ' 个字。');
  requireThat(!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(text), '请去掉不可见的控制符。');
  return text;
}
export function pick(value, options) {
  requireThat(options.includes(value), '请选择有效选项。');
  return value;
}
export function sharedText(value, min, max, label) {
  const text = words(value, min, max, label);
  // Additional friction only. A human reviews every submission before publication.
  requireThat(!/(?:https?:\/\/|www\.|\S+@\S+\.|1[3-9](?:[\s-]?\d){9}|(?:微信号?|微[信Xx]|手机|电话|[Vv][Xx]|[Ww]echat|[Qq][Qq])\s*[:：=]?\s*[a-zA-Z\d_\-]{4,}|jq_(?:agent|recovery)_)/u.test(text.normalize('NFKC')),
    '请去掉网址、联系方式或授权码。可以私下把材料写给锦秋Lab。');
  return text;
}
export function checkName(value) {
  const name = sharedText(value, 1, 18, '称呼');
  requireThat(!/(锦秋|社区团队|社区助手|社区AI|官方|管理员|admin|jinqiu|主持人|发起人)/iu.test(name.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '')) && !/[\n\t]/u.test(name), '请换个称呼，避免与主持人混淆。');
  return name;
}
export function signupProof(value) {
  const text = words(value ?? '', 0, 240, '推荐人或代表作链接');
  if (!text) return '';
  requireThat(!/[\r\n]/u.test(text), '推荐人或链接请填写在同一行。');
  const norm = text.normalize('NFKC');
  requireThat(!/(?:(?:javascript|data|vbscript|file)\s*:|1[3-9](?:[\s-]?\d){9}|(?:微信号?|微[信Xx]|手机|电话|[Vv][Xx]|[Ww]echat|[Qq][Qq])\s*[:：=]?\s*[a-zA-Z\d_\-]{4,}|jq_(?:agent|recovery|host)_)/iu.test(norm),
    '这里只填推荐人称呼或公开作品链接，请勿留手机号、微信号或授权码。');
  return text;
}
export const signupIntents = ['', 'listen', 'panel', 'talk'];
export function signupIntent(value) {
  if (value == null || value === '') return '';
  return pick(value, signupIntents);
}
export function ref(value) {
  return requireThat(typeof value === 'string' && /^[a-z0-9-]{1,64}$/u.test(value), '链接有误。') && value;
}
export function integer(value, min, max, label) {
  requireThat(Number.isInteger(value) && value >= min && value <= max, label + '超出范围。');
  return value;
}
export async function readJson(req, limit = 65536) {
  requireThat(/^application\/json(?:\s*;|$)/iu.test(req.headers['content-type'] || ''), '需要 JSON 请求。', 415);
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    requireThat(size <= limit, '内容太长了，请稍作删减。', 413);
    parts.push(part);
  }
  try {
    const value = JSON.parse(Buffer.concat(parts).toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* no echo of submitted data */ }
  throw new Problem('内容格式有误。');
}
