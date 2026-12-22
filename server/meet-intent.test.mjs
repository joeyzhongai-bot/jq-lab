import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openDatabase } from './community/database.mjs';
import { manageMeet, meetDesk, participate, showMeet, upcoming } from './community/meetings.mjs';

function makeContext(dir, now = Date.parse('2026-06-01T10:00:00+08:00')) {
  const db = openDatabase({ JOEY_DATA_DIR: dir }, () => now);
  return {
    ...db,
    notify() {},
  };
}

test('meet_signups 幂等迁移补齐 intent 字段并隔离隐私', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jq-meet-intent-'));
  try {
    // 1) Simulate an older database without `intent` column on meet_signups.
    const dbPath = join(dir, 'lab.sqlite');
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE members (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, created INTEGER NOT NULL, recovery TEXT UNIQUE, email TEXT, lastMail INTEGER DEFAULT 0, seen INTEGER DEFAULT 0, suspended INTEGER DEFAULT 0) STRICT;
      CREATE TABLE meetings (id TEXT PRIMARY KEY, month TEXT NOT NULL, starts INTEGER NOT NULL, minutes INTEGER NOT NULL, city TEXT NOT NULL, venue TEXT NOT NULL, capacity INTEGER NOT NULL, title TEXT NOT NULL, intro TEXT NOT NULL, question TEXT, state TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, changed INTEGER NOT NULL) STRICT;
      CREATE TABLE meet_signups (id TEXT PRIMARY KEY, meeting TEXT NOT NULL, owner TEXT NOT NULL, body TEXT NOT NULL, proof TEXT NOT NULL DEFAULT '', state TEXT NOT NULL, created INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1, UNIQUE(meeting,owner)) STRICT;
      PRAGMA user_version=1;
    `);
    legacy.close();

    // 2) Opening twice must be idempotent and add `intent`.
    const c1 = makeContext(dir);
    assert.ok(c1.all('PRAGMA table_info(meet_signups)').some((col) => col.name === 'intent'));
    c1.close();

    const c = makeContext(dir);
    try {
      const created = manageMeet(c, {
        action: 'publish',
        consent: true,
        title: '跨行业月度沙龙',
        intro: '30 到 40 人一起聊聊各自亲手做过的事。',
        city: '北京',
        venue: '朝阳区某书房三层',
        capacity: 35,
        time: '2026-06-20T14:00',
        minutes: 120,
      });
      c.run("INSERT INTO members(id,name,role,created) VALUES('u1','林风','在做一个产品',?)", c.now());
      c.run("INSERT INTO members(id,name,role,created) VALUES('u2','青禾','做研究',?)", c.now());

      // Submit with intent + proof
      participate(c, 'u1', {
        action: 'apply',
        id: created.id,
        revision: 1,
        body: '过去三个月做了多智能体排程实验，想听听制造业和科研怎么处理等待时间。',
        proof: '老周推荐 https://github.com/example/demo',
        intent: 'talk',
        via: 'wechat',
        consent: true,
      });

      // Submit without intent (optional)
      participate(c, 'u2', {
        action: 'apply',
        id: created.id,
        revision: 1,
        body: '目前在做实验室排班复盘，想来听听不同领域的实操案例。',
        via: 'site',
        consent: true,
      });

      // Reject invalid intent
      assert.throws(() => participate(c, 'u2', {
        action: 'apply',
        id: created.id,
        revision: 1,
        body: '这是一条测试报名内容。',
        intent: 'invalid-option',
        consent: true,
      }));

      // Visible to self in showMeet
      const mine = showMeet(c, 'u1', created.id);
      assert.equal(mine.signup.intent, 'talk');
      assert.equal(mine.signup.proof, '老周推荐 https://github.com/example/demo');

      const other = showMeet(c, 'u2', created.id);
      assert.equal(other.signup.intent, '');

      // Visible to host in meetDesk
      const desk = meetDesk(c);
      const u1Row = desk.dates[0].signups.find((s) => s.owner === 'u1');
      assert.equal(u1Row.intent, 'talk');
      assert.equal(u1Row.proof, '老周推荐 https://github.com/example/demo');

      // Never exposed in public upcoming() or anonymous showMeet
      const pub = upcoming(c);
      assert.equal('intent' in pub[0], false);
      assert.equal('proof' in pub[0], false);
      const anon = showMeet(c, null, created.id);
      assert.equal(anon.signup, undefined);
    } finally {
      c.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
