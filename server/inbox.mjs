import { inbox, settings } from './storage.mjs';
const records = inbox(settings()).entries();
const query = process.argv[2];
const safe = text => text.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/gu, '');
const label = item => item.kind === 'community' ? '社区来信' : '项目提纲';
if (!query) {
  if (!records.length) console.log('收件箱里还没有来信或项目提纲。');
  for (const item of records) {
    console.log(item.id, item.created, label(item), safe(item.name).replaceAll('\n', ' '), safe(item.brief).replaceAll('\n', ' ').slice(0, 48));
  }
  if (records.length) console.log('查看全文请运行 npm run inbox -- <编号>');
} else {
  const item = records.find(r => r.id === query);
  if (!item) process.exitCode = 1;
  else console.log(item.created, label(item), safe(item.name), safe(item.email), '\n\n' + safe(item.brief));
}
