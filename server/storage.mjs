import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';

export const retentionDays = 30;
export function settings() {
  if (existsSync('.env.talk.local')) process.loadEnvFile('.env.talk.local');
  return process.env;
}

export function letterRoot(env) {
  const root = resolve(env.JOEY_INBOX || join(env.JOEY_DATA_DIR || join(homedir(), '.joey-lab', 'community'), 'letters'));
  const project = realpathSync(process.cwd());
  for (const path of [root, ...(existsSync(root)?[realpathSync(root)]:[])]) {
    if (path === project || path.startsWith(project + sep) || path === homedir() || path === sep) {
      throw Error('收件箱需要独立的私有目录，不可放在站点源码或静态目录中。');
    }
  }
  return root;
}

export function inbox(env) {
  const root=letterRoot(env);
  function entries() {
    if (!existsSync(root)) return [];
    const records = [];
    const deadline = Date.now() - retentionDays * 86400000;
    for (const name of readdirSync(root)) {
      if (!/^joey-talk-[a-f0-9-]{36}\.json$/u.test(name)) continue;
      const file = join(root, name);
      const data = JSON.parse(readFileSync(file, 'utf8'));
      if (Date.parse(data.created) < deadline) unlinkSync(file);
      else records.push(data);
    }
    return records.sort((a, b) => b.created.localeCompare(a.created));
  }
  function add({ name, email, brief, kind }) {
    mkdirSync(root, { mode: 0o700, recursive: true });
    letterRoot(env);
    const id = randomUUID();
    const filename = join(root, 'joey-talk-' + id + '.json');
    const record = { id, created: new Date().toISOString(), name, email, brief };
    if (kind === 'community') record.kind = kind;
    writeFileSync(filename + '.tmp', JSON.stringify(record), { mode: 0o600, flag: 'wx' });
    renameSync(filename + '.tmp', filename);
    return { id, created: record.created };
  }
  function remove(id) {
    if (typeof id!=='string' || !/^[a-f0-9-]{36}$/u.test(id)) return { removed:false };
    const file=join(root,'joey-talk-'+id+'.json');
    if (existsSync(file)) unlinkSync(file);
    return { removed:true };
  }
  return { add, entries, remove };
}
