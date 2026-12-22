import { replyTools, copyText } from './reply-tools';
import { agentPrompt, pastedInstruction } from '../utils/talk-prompts.mjs';
import { extractProject, projectLimit } from './project-file';
import type { Meet, MeetView } from '../lib/meeting';

type Config = { pairing?: boolean; handoff?: boolean; rounds: number; model: boolean; demo?: boolean; retentionDays: number; bookingOpen: boolean };
type QuestionSource = 'model' | 'guide';
type Conversation = {
  delegate?: { token: string; expires: number; index?: number };
  ended?: boolean;
  project: string;
  turns: Array<{ question: string; answer: string; source: QuestionSource }>;
  question: string;
  brief: string;
  source?: QuestionSource | 'extract';
  token?: string;
  shared?: { id: string };
  booking?: { provider: string; url: string };
};
const find = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const button = (s: string) => find<HTMLButtonElement>(s);
const hide = (s: string, hidden = true) => { find(s).hidden = hidden; };
const showText = (s: string, value: string) => { find(s).textContent = value; };
const root = find('[data-talk]');
const input = find<HTMLTextAreaElement>('#message');
const attachment = find<HTMLInputElement>('#attachment');
const compose = find<HTMLFormElement>('#compose');
const setPrompt = replyTools(compose, input);
const brief = find<HTMLTextAreaElement>('#brief');
const share = find<HTMLFormElement>('#share');
const historyPanel = find<HTMLDetailsElement>('#history');
const endDialog = find<HTMLDialogElement>('#end-dialog');
const entry = 'jqlab-talk-session';
let config: Config | undefined;
let session: Conversation | undefined;
let busy = false;
let token = '';
let fileLoaded = false;
let original = '';
try { token = sessionStorage.getItem(entry) || ''; } catch { /* Private window without web storage. */ }

function saveToken(value: string) {
  token = value;
  try {
    if (value) sessionStorage.setItem(entry, value);
    else sessionStorage.removeItem(entry);
  } catch { /* The in-memory session still works. */ }
}

async function request<T>(action: string, data?: object): Promise<T> {
  const response = await fetch('/api/talk/' + action, {
    method: data ? 'POST' : 'GET',
    body: data ? JSON.stringify(data) : undefined,
    headers: {
      ...(data ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(120000),
  });
  if (!response.headers.get('content-type')?.includes('application/json')) throw Error('对话服务暂时未开放。');
  const result = await response.json();
  if (response.status === 410) {
    saveToken('');
    if (session) button('#restart').textContent = '重新开始';
  }
  if (!response.ok) throw Error(result.error || '连接失败，请稍后再试。');
  return result;
}

function report(error: unknown) {
  const message = error instanceof Error && !(error instanceof TypeError) && !(error instanceof DOMException)
    ? error.message : '暂时连不上对话服务，稍后可以重试。';
  showText('#problem', message);
  find('#problem').focus();
}
function refresh() {
  const value = input.value.trim();
  const limit = session ? 1200 : projectLimit;
  const excess = input.value.length - limit;
  const warning = pastedInstruction(value, session?.question);
  showText('#paste-tip', warning || (value && !busy && !fileLoaded ? '请核对内容，删去不想分享的细节再发送。' : ''));
  find('#paste-tip').classList.toggle('warning', !!warning);
  button('#send').disabled = busy || !config || !!warning || excess > 0 || value.length < (session ? 1 : 5) || Boolean(session && !token);
  hide('#pair', !config?.pairing || !!session && (!config.handoff || !token || !!session.delegate || !session.question));
  const counter = find('#counter');
  counter.classList.toggle('over', excess > 0);
  counter.textContent = excess > 0 ? '请删减 ' + excess + ' 字' : value ? input.value.length + ' / ' + limit : '';
  button('#example').hidden = Boolean(input.value || fileLoaded);
  if (!session && !busy && value.length > 0 && value.length < 5) counter.textContent = '至少 5 个字';
}
function loading(message = '') {
  busy = !!message;
  const active = session && session.turns.length + 1 === config?.rounds;
  const normal = !session ? '开始对话' : active ? '整理提纲' : '继续';
  const pending = message.includes('提取') ? '提取中…' : active ? '整理中…' : '阅读中…';
  showText('#send span', busy ? pending : normal);
  showText('#notice', message);
  if (busy) showText('#problem', '');
  root.setAttribute('aria-busy', String(busy));
  for (const el of root.querySelectorAll<HTMLButtonElement>('button:not(#continue)')) el.disabled = busy;
  input.readOnly = busy;
  brief.readOnly = busy || !!session?.shared;
  for (const field of share.querySelectorAll('input')) field.disabled = busy;
  refresh();
}

function questionSource(source: Conversation['source']) {
  return source === 'model' ? 'AI 追问' : '预设问题';
}

function mode() {
  if (!config) return;
  const count = config.rounds === 3 ? '三个' : config.rounds + ' 个';
  showText('#intro-mode', config.model
    ? (config.demo?'电脑上的 AI':'社区 AI') + '会结合你的经历问' + count + '问题。'
    : '用' + count + '预设问题理一理思路。');
  showText('#pair-mode', config.model ? '社区的问题' : '预设问题');
  showText('#mode', session ? '' : '聊完会生成提纲，是否分享由你决定。');
}

function fitBrief() {
  if (CSS.supports('field-sizing', 'content') || find('#review').hidden) return;
  brief.style.height = 'auto';
  brief.style.height = (brief.scrollHeight + 2) + 'px';
}
brief.addEventListener('input', fitBrief);
window.addEventListener('resize', fitBrief);

function render(next: Conversation) {
  if (next.ended) { exitPair(); return; }
  const keepDraft = session?.delegate?.index === next.turns.length && session.question === next.question;
  session = next;
  if (next.token) saveToken(next.token);
  cleanPairLink();
  if (next.delegate) { displayPair(next); return; }
  clearTimeout(refreshTimer);
  hide('#agent');
  hide('.context', false);
  root.toggleAttribute('data-started', true);
  hide('.welcome'); hide('#attach'); hide('#filename'); hide('#remove-file'); hide('#file-tip');
  hide('.session-tools', false); hide('#history', false);
  historyPanel.open = false;
  const log = find('#transcript');
  log.replaceChildren();
  function line(label: string, body: string) {
    const title = document.createElement('h3');
    title.textContent = label;
    const note = document.createElement('p');
    note.textContent = body;
    log.append(title, note);
  }
  line('开场介绍', next.project);
  next.turns.forEach(t => line(questionSource(t.source) + ' · ' + t.question, t.answer));
  const done = !!next.brief;
  hide('#compose', done); hide('.question', done); hide('#review', !done);
  if (!keepDraft) input.value = '';
  input.style.height = '';
  original = '';
  fileLoaded = false;
  showText('#filename', '');
  showText('#file-tip', '');
  mode();
  if (!done) {
    showText('#question-source', questionSource(next.source));
    setPrompt(next.question);
    input.setAttribute('aria-label', '你的回答，或粘贴 AI 的回答');
    input.placeholder = '粘贴 AI 的回答，或自己写';
    showText('#progress', '第 ' + (next.turns.length + 1) + ' / ' + config!.rounds + ' 轮');
    showText('#question', next.question);
    find('#question').focus({ preventScroll: true });
  } else {
    showText('#question-source', '对话提纲');
    showText('#progress', '');
    brief.value = next.brief;
    fitBrief();
    brief.readOnly = !!next.shared;
    hide('#show-share', !!next.shared); hide('#received', !next.shared); hide('#share');
    button('#show-share').setAttribute('aria-expanded','false');
    hide('.community-next',false);
    void offerMeeting();
    if (next.shared) {
      share.reset();
      showText('#draft-hint', '这份提纲已提交，你可以复制或下载留存。');
    }
    if (config?.demo) {
      showText('#draft-hint', next.shared ? '已存入演示收件箱，没有发送邮件。' : '你可以修改提纲，再决定是否交给演示主持人。');
      showText('#received','提纲已送达演示收件箱。提问和报名都需要另行确认。');
    }
    hide('.booking', !next.booking);
    hide('#booking', !next.booking);
    if (next.booking) {
      const link = find<HTMLAnchorElement>('#booking');
      link.href = next.booking.url;
      showText('#booking span', '前往' + next.booking.provider + '预约');
      showText('#booking-info', '在日历上选一个双方都方便的时间。以日历预约成功提示为准。');
    }
    find('#review-title').focus({ preventScroll: true });
  }
  scrollTo({ top: 0, behavior: 'instant' });
}

async function connect() {
  hide('#reconnect');
  try {
    config = await request<Config>('status');
    if (config.demo) {
      showText('#show-share','提交演示提纲');
      showText('#share .consent span','我同意将提纲保存到本机演示收件箱，保留 ' + config.retentionDays + ' 天。不会发邮件或预约。');
      for (const [name,value] of [['name','体验访客'],['email','demo@example.invalid']]) {
        const field=find<HTMLInputElement>('#share [name="'+name+'"]');
        field.autocomplete='off';
        field.defaultValue=value;
        field.readOnly=name==='email';
      }
    }
    else showText('#days', String(config.retentionDays));
    showText('#problem', '');
    mode();
    if (!token) {
      if (location.hash === '#agent' && config.pairing) await startPair();
    } else {
      loading('正在恢复本次对话…');
      render(await request<Conversation>('session', {}));
    }
  } catch (e) {
    if (token) config = undefined;
    report(e);
    hide('#reconnect', !!config && !token);
  } finally { loading(); }
}

async function loadFile(file: File) {
  if (busy || session) return;
  loading('正在本地提取文字…');
  try {
    const { text, blank } = await extractProject(file);
    original = input.value;
    input.value = (original.trim() ? original + '\n\n' : '') + text;
    input.style.height = 'min(36vh, 330px)';
    fileLoaded = true;
    showText('#filename', file.name);
    hide('#filename', false); hide('#attach'); hide('#remove-file', false);
    showText('#file-tip', (blank > 0 ? '有 ' + blank + ' 页未读到文字。' : '') +
      '请检查提取出的文字，删去隐私和机密。原文件不会上传。' + (input.value.length > projectLimit
        ? '请先删减至 10,000 字以内。' : '可以直接删改，确认后再开始。'));
    hide('#file-tip', false);
    pad.scrollIntoView({ block: 'center', behavior: 'instant' });
  } catch (e) { report(e); }
  finally { loading(); attachment.value = ''; }
}

button('#attach').onclick = () => attachment.click();
attachment.onchange = () => { if (attachment.files?.length) void loadFile(attachment.files[0]); };
button('#remove-file').onclick = () => {
  input.value = original;
  input.style.height = '';
  original = '';
  fileLoaded = false;
  showText('#file-tip', ''); showText('#filename', '');
  hide('#filename'); hide('#remove-file'); hide('#file-tip'); hide('#attach', false);
  showText('#problem', '');
  input.focus(); refresh();
};
const pad = find('#pad');
pad.ondragover = event => {
  event.preventDefault();
  if (!session && !busy && !fileLoaded) pad.classList.add('over');
};
pad.ondragleave = () => pad.classList.remove('over');
pad.ondrop = event => {
  event.preventDefault();
  pad.classList.remove('over');
  if (busy || session) return;
  const files = event.dataTransfer?.files;
  if (fileLoaded || files?.length !== 1) return report(Error('每次可以上传一份材料，请先移除已有文件。'));
  void loadFile(files[0]);
};

button('#example').onclick = () => {
  input.value = '我们好几次聊到，为什么有人背熟了面试题，一被追问就答不上来。她起初做了个题库。陪室友练了几次后，她改做了一个会追问的 AI 陪练，打算下周请同学试试。';
  input.dispatchEvent(new Event('input'));
  input.focus(); input.scrollTop = 0;
};
input.oninput = refresh;
input.onkeydown = event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing && !button('#send').disabled) {
    event.preventDefault();
    compose.requestSubmit();
  }
};
compose.onsubmit = async event => {
  event.preventDefault();
  if (button('#send').disabled) return;
  const value = input.value.trim();
  const last = session && session.turns.length + 1 === config!.rounds;
  loading(last ? '正在根据你的回答整理提纲…' : session ? '正在读你的回答…' : '正在读你的介绍…');
  try {
    render(session
      ? await request<Conversation>('answer', { answer: value, index: session.turns.length })
      : await request<Conversation>('start', { project: value }));
  } catch (e) { report(e); }
  finally { loading(); }
};
button('#copy').onclick = async () => {
  if (await copyText(brief.value)) showText('#notice', '提纲已复制。');
  else {
    brief.select();
    showText('#notice', '已选中提纲，请手动复制。');
  }
};
button('#download').onclick = () => {
  const url = URL.createObjectURL(new Blob([brief.value], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = '锦秋Lab-会面提纲.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};
async function choose(meeting?:Meet) {
  if (busy || !session?.brief) return;
  const value = brief.value;
  const dialog = find<HTMLDialogElement>('#carry');
  try {
    const {chooseParagraph} = await import('../lib/brief-question');
    if (!dialog.open && !busy && session?.brief && value === brief.value) chooseParagraph(dialog,value,meeting);
  } catch {
    showText('#problem','选段工具暂时没有加载成功。请重试，或复制想分享的文字，从空白开始。');
  }
}
button('#choose-passage').onclick = () => void choose();
async function offerMeeting() {
  const action=button('#choose-meeting');
  action.hidden=true;
  try {
    // Check public dates anonymously. Read the user's signup only after selection.
    const res=await fetch('/api/lab/meet',{credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
    if (!res.ok) return;
    const {list}:MeetView=await res.json();
    const meet=list.find(m=>m.phase==='open'||m.phase==='full');
    if (!meet) return;
    action.onclick=()=>void choose(meet);
    action.hidden=false;
  } catch { /* Event discovery is optional. The brief and public question still work. */ }
}
button('#show-share').onclick = () => {
  share.hidden = !share.hidden;
  if (share.hidden) find<HTMLInputElement>('#share input[name=consent]').checked=false;
  showText('#show-share',share.hidden?(config?.demo?'提交演示提纲':'留给锦秋Lab'):'取消提交');
  button('#show-share').setAttribute('aria-expanded', String(!share.hidden));
  hide('.community-next',!share.hidden);
  if (config?.demo && !share.hidden) share.scrollIntoView({block:'center'});
  if (!share.hidden) find<HTMLInputElement>(config?.demo?'#share input[name=consent]':'#share input').focus();
};
share.onsubmit = async event => {
  event.preventDefault();
  if (busy || !session || session.shared) return;
  if (!brief.value.trim()) { brief.focus(); return; }
  const data = new FormData(share);
  loading('正在提交你确认的提纲…');
  try {
    render(await request<Conversation>('share', {
      brief: brief.value.trim(), name: data.get('name'), email: data.get('email'), consent: data.get('consent') === 'on',
    }));
    find('#received').scrollIntoView({block:'center'});
  } catch (e) { report(e); }
  finally { loading(); }
};
button('#restart').onclick = () => endDialog.showModal();
button('#continue').onclick = () => endDialog.close();
button('#end').onclick = async () => {
  endDialog.close();
  loading('正在清除本次对话…');
  try {
    if (token) await request('end', {});
    saveToken('');
    location.reload();
  } catch (e) {
    if (!token) location.reload();
    else report(e);
  } finally { loading(); }
};
// Only the browser holds the owner token. The text copied to an Agent carries a separate, short-lived key.
let refreshTimer = 0;
let takingOver = false;
const manual = find<HTMLTextAreaElement>('#pair-text');
function cleanPairLink() {
  if (location.hash === '#agent') history.replaceState(null, '', location.pathname);
}
function exitPair() {
  clearTimeout(refreshTimer);
  cleanPairLink();
  saveToken('');
  session = undefined;
  manual.value = '';
  manual.hidden = true;
  hide('#agent'); hide('#pair-log');
  hide('#pair-actions', false);
  hide('.welcome', false); hide('#compose', false); hide('.context', false);
  showText('#pair-note', ''); showText('#pair-history', ''); showText('#problem', '');
  refresh();
  find('#talk-title').focus();
}
async function startPair() {
  if (busy || !config?.pairing || (token && (!config.handoff || !session?.question || session.delegate))) return;
  cleanPairLink();
  loading('正在准备代聊指令…');
  try {
    render(await request<Conversation>('pair', session ? { index: session.turns.length } : {}));
    find('#pair-title').focus({ preventScroll: true });
    scrollTo({ top: 0, behavior: 'instant' });
  } catch (e) { report(e); }
  finally { loading(); }
}
function instruction() {
  const grant = session?.delegate;
  if (!grant || grant.expires <= Date.now()) throw Error('已过期');
  return agentPrompt(location.origin, grant, session!.question);
}
function displayPair(next: Conversation) {
  const grant = next.delegate!;
  const waiting = !next.project || grant.index === next.turns.length;
  hide('.session-tools'); hide('#history'); hide('.question');
  hide('.welcome'); hide('#compose'); hide('.context'); hide('#agent', false);
  hide('#share-agent', !navigator.share);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  hide('#preview-limit', !local && location.protocol !== 'http:');
  if (!local) showText('#preview-limit', '当前是局域网预览。Agent 需要能访问这个地址，请用虚构资料体验。');
  const seconds = Math.max(0, Math.ceil((grant.expires - Date.now()) / 1000));
  showText('#remaining', '剩余 ' + Math.ceil(seconds / 60) + ' 分钟');
  showText('#pair-state', waiting ? '等待你的 Agent 接入' : '正在聊第 ' + (next.turns.length + 1) + ' / ' + config!.rounds + ' 轮');
  showText('#latest-question', next.question ? questionSource(next.source) + ' · ' + next.question : '发送指令后，回来这里查看进度。');
  showText('#takeover', next.project ? '我来接着聊' : '取消代聊，自己聊');
  hide('#pair-actions', !waiting);
  hide('#pair-log', !next.project);
  if (next.project) {
    showText('#pair-history', [next.project, ...next.turns.map(t => questionSource(t.source) + ' · ' + t.question + '\n' + t.answer)].join('\n\n'));
  }
  if (!waiting) {
    manual.hidden = true;
    manual.value = '';
    showText('#pair-note', '');
  }
  scheduleRefresh();
}
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  if (!document.hidden && session?.delegate && !takingOver) refreshTimer = window.setTimeout(pollPair, 3500);
}
let polling = false;
async function pollPair() {
  if (polling || takingOver || !session?.delegate || document.hidden) return;
  const grant = session.delegate;
  polling = true;
  try {
    const next = await request<Conversation>('session', {});
    if (session?.delegate !== grant || takingOver) return;
    showText('#problem', '');
    if (next.delegate) displayPair(next);
    else {
      manual.value = '';
      manual.hidden = true;
      showText('#pair-note', '');
      render(next);
      refresh();
      if (next.brief) showText('#draft-hint', '你的 Agent 已聊完。请核对内容，改好后再决定是否留给锦秋Lab。');
    }
  } catch (error) {
    if (session?.delegate !== grant || takingOver) return;
    if (!token) exitPair();
    else { showText('#problem', '暂时无法同步，正在重试…'); scheduleRefresh(); }
  } finally { polling = false; }
}
async function transmit(share: boolean) {
  let text = '';
  try {
    text = instruction();
    if (share) await navigator.share({ text });
    else if (!await copyText(text)) throw Error('手动复制');
    manual.hidden = true;
    manual.value = '';
    showText('#pair-note', share ? '已打开分享，请回到这里查看进度。' : '已复制，请粘贴到你和 Agent 的私聊里。');
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    if (!text) { showText('#pair-note', '授权已过期。'); void pollPair(); return; }
    manual.value = text;
    manual.hidden = false;
    manual.select();
    showText('#pair-note', '请手动复制，指令中包含私密的临时授权。');
  }
}
button('#pair').onclick = () => { void startPair(); };
button('#copy-agent').onclick = () => { void transmit(false); };
button('#share-agent').onclick = () => { void transmit(true); };
button('#takeover').onclick = async () => {
  if (busy || takingOver) return;
  takingOver = true; clearTimeout(refreshTimer);
  loading('正在收回代聊授权…');
  try {
    const next = await request<Conversation>('takeover', {});
    manual.value = '';
    manual.hidden = true;
    showText('#pair-note', '');
    render(next);
  } catch (error) {
    if (!token) exitPair();
    else report(error);
  } finally { takingOver = false; loading(); scheduleRefresh(); }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearTimeout(refreshTimer);
  else void pollPair();
});
window.addEventListener('pageshow', event => { if (event.persisted) void pollPair(); });
window.addEventListener('hashchange', () => {
  if (location.hash !== '#agent') return;
  cleanPairLink();
  if (session?.brief) showText('#notice', '对话已完成，请先核对提纲。');
  else void startPair();
});
button('#reconnect').onclick = () => { void connect(); };
void connect();
