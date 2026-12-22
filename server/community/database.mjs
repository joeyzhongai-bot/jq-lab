import { brandName } from '../../src/utils/brand.mjs';
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { starters } from '../../src/utils/community.mjs';
import { DAY } from './common.mjs';

export function privateRoot(env) {
  const path = resolve(env.JOEY_DATA_DIR || join(homedir(), '.joey-lab', 'community'));
  function check(target) {
    const project = realpathSync(process.cwd());
    if ([project, sep, homedir()].includes(target) || target.startsWith(project + sep))
      throw Error('JOEY_DATA_DIR 需指向站点之外单独的私有目录。');
  }
  check(path);
  mkdirSync(path, { mode: 0o700, recursive: true });
  check(realpathSync(path));
  return path;
}

export function openDatabase(env, now) {
  const root = privateRoot(env);
  const path = join(root, 'lab.sqlite');
  const db = new DatabaseSync(path);
  chmodSync(path, 0o600);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;');
  const one = (sql, ...values) => db.prepare(sql).get(...values);
  const all = (sql, ...values) => db.prepare(sql).all(...values);
  const run = (sql, ...values) => db.prepare(sql).run(...values);
  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = operation();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  if (one('PRAGMA user_version').user_version > 1) throw Error('请先升级服务，数据库版本较新。');
  transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS members (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, created INTEGER NOT NULL,
        recovery TEXT UNIQUE, email TEXT, lastMail INTEGER DEFAULT 0, seen INTEGER DEFAULT 0,
        suspended INTEGER DEFAULT 0
      ) STRICT;
      CREATE TABLE IF NOT EXISTS sessions (
        hash TEXT PRIMARY KEY, owner TEXT REFERENCES members ON DELETE CASCADE, expires INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS mail_optouts (
        hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES members ON DELETE CASCADE, expires INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS optouts_by_owner ON mail_optouts(owner);
      CREATE INDEX IF NOT EXISTS optouts_by_age ON mail_optouts(expires);
      CREATE TABLE IF NOT EXISTS posts (
        id TEXT PRIMARY KEY, owner TEXT REFERENCES members ON DELETE CASCADE, parent TEXT REFERENCES posts ON DELETE CASCADE,
        scope TEXT DEFAULT 'public', name TEXT, role TEXT, tag TEXT, title TEXT, body TEXT, source TEXT, sourceTitle TEXT,
        state TEXT, reason TEXT DEFAULT '', open INTEGER DEFAULT 0, created INTEGER, published INTEGER DEFAULT 0,
        pinned INTEGER DEFAULT 0
      ) STRICT;
      CREATE INDEX IF NOT EXISTS posts_by_owner ON posts(owner,created);
      CREATE INDEX IF NOT EXISTS posts_by_parent ON posts(parent,state,published);
      CREATE TABLE IF NOT EXISTS result_sources (
        result TEXT PRIMARY KEY REFERENCES posts ON DELETE CASCADE,
        inspiration TEXT NOT NULL REFERENCES posts ON DELETE CASCADE
      ) STRICT;
      CREATE INDEX IF NOT EXISTS by_inspiration ON result_sources(inspiration);
      CREATE TABLE IF NOT EXISTS intro_targets (
        application TEXT PRIMARY KEY REFERENCES posts ON DELETE CASCADE,
        target TEXT REFERENCES posts ON DELETE SET NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS intro_by_target ON intro_targets(target);
      CREATE TRIGGER IF NOT EXISTS intro_target_closed AFTER UPDATE OF open ON posts
      WHEN NEW.open=0 AND OLD.open=1
      BEGIN
        UPDATE posts SET state='declined',reason='对方暂停了介绍。'
        WHERE state='pending' AND id IN (SELECT application FROM intro_targets WHERE target=NEW.id);
      END;
      CREATE TRIGGER IF NOT EXISTS intro_target_removed AFTER UPDATE OF target ON intro_targets
      WHEN NEW.target IS NULL
      BEGIN
        UPDATE posts SET state='declined',reason='原文已经撤回。' WHERE id=NEW.application AND state='pending';
      END;
      -- Separate consent for suggestions. Store references, never a second copy of a bio.
      CREATE TABLE IF NOT EXISTS scouts (
        post TEXT PRIMARY KEY REFERENCES posts ON DELETE CASCADE
      ) STRICT;
      CREATE TABLE IF NOT EXISTS leads (
        anchor TEXT REFERENCES scouts(post) ON DELETE CASCADE,
        target TEXT REFERENCES posts ON DELETE CASCADE,
        created INTEGER NOT NULL, delivered INTEGER, hidden INTEGER DEFAULT 0,
        PRIMARY KEY(anchor,target)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS leads_by_target ON leads(target);
      CREATE INDEX IF NOT EXISTS leads_by_delivery ON leads(delivered,created);
      CREATE TABLE IF NOT EXISTS scout_jobs (
        post TEXT PRIMARY KEY REFERENCES posts ON DELETE CASCADE, created INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS scout_reviews (
        id TEXT PRIMARY KEY,
        anchor TEXT NOT NULL REFERENCES scouts(post) ON DELETE CASCADE,
        target TEXT NOT NULL REFERENCES posts ON DELETE CASCADE,
        quoteA TEXT NOT NULL, quoteB TEXT NOT NULL, question TEXT NOT NULL,
        created INTEGER NOT NULL, note TEXT, UNIQUE(anchor,target)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS scout_reviews_target ON scout_reviews(target);
      CREATE TABLE IF NOT EXISTS scout_firsts (
        review TEXT PRIMARY KEY REFERENCES scout_reviews(id) ON DELETE CASCADE
      ) STRICT;
      CREATE TRIGGER IF NOT EXISTS scout_review_closed AFTER UPDATE OF open,state ON posts
      WHEN NEW.open=0 OR NEW.state NOT IN ('live','pending')
      BEGIN
        DELETE FROM scout_jobs WHERE post=NEW.id;
        DELETE FROM scout_reviews WHERE target=NEW.id;
      END;
      CREATE TRIGGER IF NOT EXISTS scout_closed AFTER UPDATE OF open,state ON posts
      WHEN NEW.open=0 OR NEW.state NOT IN ('live','pending')
      BEGIN
        DELETE FROM scouts WHERE post=NEW.id;
        DELETE FROM leads WHERE target=NEW.id;
      END;
      CREATE TABLE IF NOT EXISTS accepts_agent (
        post TEXT PRIMARY KEY REFERENCES posts ON DELETE CASCADE
      ) STRICT;
      CREATE TABLE IF NOT EXISTS grants (
        hash TEXT PRIMARY KEY, post TEXT UNIQUE REFERENCES posts ON DELETE CASCADE, expires INTEGER, created INTEGER
      ) STRICT;
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY, a TEXT REFERENCES posts ON DELETE CASCADE, b TEXT REFERENCES posts ON DELETE CASCADE,
        question TEXT NOT NULL, answer TEXT DEFAULT '', state TEXT, created INTEGER, changed INTEGER,
        messageId TEXT, replyId TEXT, method TEXT, UNIQUE(a,messageId)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS tasks_by_target ON tasks(b,state,changed);
      -- Until a member confirms, the proposal is private to the grant. It must
      -- not affect the recipient's inbox, discovery results or contact limits.
      CREATE TABLE IF NOT EXISTS agent_drafts (
        id TEXT PRIMARY KEY, post TEXT NOT NULL REFERENCES grants(post) ON DELETE CASCADE,
        peer TEXT NOT NULL REFERENCES posts ON DELETE CASCADE,
        replyTo TEXT REFERENCES tasks ON DELETE CASCADE,
        messageId TEXT NOT NULL, body TEXT NOT NULL, reason TEXT NOT NULL,
        state TEXT NOT NULL, created INTEGER NOT NULL, changed INTEGER NOT NULL,
        event INTEGER REFERENCES events(id) ON DELETE SET NULL, UNIQUE(post,messageId), UNIQUE(replyTo)
      ) STRICT;
      -- A recipient can remove their post and its drafts. Keep the single-use
      -- mark until the grant ends, without keeping any record of the recipient.
      CREATE TABLE IF NOT EXISTS agent_question_used (
        post TEXT PRIMARY KEY REFERENCES grants(post) ON DELETE CASCADE
      ) STRICT;
      CREATE TRIGGER IF NOT EXISTS remove_draft_notice AFTER DELETE ON agent_drafts
      BEGIN DELETE FROM events WHERE id=OLD.event; END;
      CREATE TRIGGER IF NOT EXISTS clear_draft_notice AFTER UPDATE OF state ON agent_drafts
      WHEN NEW.state!='pending'
      BEGIN DELETE FROM events WHERE id=OLD.event; END;
      CREATE TRIGGER IF NOT EXISTS close_agent_drafts AFTER DELETE ON accepts_agent
      BEGIN DELETE FROM agent_drafts WHERE peer=OLD.post AND replyTo IS NULL; END;
      CREATE TRIGGER IF NOT EXISTS close_answer_drafts AFTER UPDATE OF state ON tasks
      WHEN NEW.state!='waiting'
      BEGIN DELETE FROM agent_drafts WHERE replyTo=NEW.id AND state='pending'; END;
      CREATE TABLE IF NOT EXISTS pairs (
        id TEXT PRIMARY KEY, a TEXT REFERENCES posts ON DELETE CASCADE, b TEXT REFERENCES posts ON DELETE CASCADE,
        task TEXT REFERENCES tasks ON DELETE SET NULL, note TEXT, yesA INTEGER DEFAULT 0, yesB INTEGER DEFAULT 0,
        state TEXT, created INTEGER, started INTEGER DEFAULT 0, changed INTEGER, due INTEGER DEFAULT 0, reminded INTEGER DEFAULT 0
      ) STRICT;
      CREATE TABLE IF NOT EXISTS followups (
        pair TEXT PRIMARY KEY REFERENCES pairs ON DELETE CASCADE, source TEXT NOT NULL,
        againA INTEGER DEFAULT 0, againB INTEGER DEFAULT 0, told INTEGER DEFAULT 0
      ) STRICT;
      INSERT OR IGNORE INTO followups(pair,source)
        SELECT r.id,coalesce(t.method,'direct') FROM pairs r LEFT JOIN tasks t ON t.id=r.task;
      CREATE TABLE IF NOT EXISTS intro_effort (
        pair TEXT PRIMARY KEY REFERENCES pairs ON DELETE CASCADE,
        minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 1440)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY, pair TEXT REFERENCES pairs ON DELETE CASCADE, owner TEXT REFERENCES members ON DELETE CASCADE,
        kind TEXT, body TEXT, outcome TEXT, evidence TEXT, next TEXT, created INTEGER
      ) STRICT;
      CREATE INDEX IF NOT EXISTS messages_by_pair ON messages(pair,created);
      CREATE TABLE IF NOT EXISTS setup (name TEXT PRIMARY KEY) STRICT;
      CREATE TABLE IF NOT EXISTS reviews (
        id TEXT PRIMARY KEY, title TEXT, sources TEXT, evidence TEXT, counter TEXT, plan TEXT,
        status TEXT, created INTEGER, changed INTEGER
      ) STRICT;
      CREATE TABLE IF NOT EXISTS stories (
        id TEXT PRIMARY KEY, kind TEXT, title TEXT, intro TEXT, body TEXT, created INTEGER,
        film TEXT, question TEXT REFERENCES posts ON DELETE SET NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS flags (
        id TEXT PRIMARY KEY, owner TEXT REFERENCES members ON DELETE CASCADE, kind TEXT, item TEXT, body TEXT, created INTEGER
      ) STRICT;
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY, owner TEXT REFERENCES members ON DELETE CASCADE, text TEXT, created INTEGER
      ) STRICT;
      CREATE INDEX IF NOT EXISTS events_by_owner ON events(owner,id);
      -- INTEGER PRIMARY KEY may reuse the most recently deleted id. A cursor
      -- captured before withdrawal must never acknowledge a newer message.
      CREATE TABLE IF NOT EXISTS event_cursor (
        slot INTEGER PRIMARY KEY CHECK(slot=1), latest INTEGER NOT NULL
      ) STRICT;
      INSERT INTO event_cursor(slot,latest)
        SELECT 1,max(coalesce((SELECT max(id) FROM events),0),coalesce((SELECT max(seen) FROM members),0))
        WHERE NOT EXISTS(SELECT 1 FROM event_cursor);
      CREATE TRIGGER IF NOT EXISTS advance_event_cursor AFTER INSERT ON events
        BEGIN UPDATE event_cursor SET latest=max(latest,NEW.id) WHERE slot=1; END;
      CREATE TABLE IF NOT EXISTS watches (
        owner TEXT REFERENCES members ON DELETE CASCADE, topic TEXT REFERENCES posts ON DELETE CASCADE,
        PRIMARY KEY(owner,topic)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS watches_by_topic ON watches(topic);
      CREATE TABLE IF NOT EXISTS trials (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES members ON DELETE CASCADE, topic TEXT NOT NULL REFERENCES posts ON DELETE CASCADE,
        plan TEXT NOT NULL, started INTEGER NOT NULL, due INTEGER NOT NULL, reminded INTEGER NOT NULL DEFAULT 0,
        finished INTEGER NOT NULL DEFAULT 0, result TEXT REFERENCES posts ON DELETE SET NULL
      ) STRICT;
      CREATE UNIQUE INDEX IF NOT EXISTS trial_active ON trials(owner,topic) WHERE finished=0;
      CREATE INDEX IF NOT EXISTS trial_result ON trials(result);
      CREATE INDEX IF NOT EXISTS trials_due ON trials(finished,reminded,due);
      CREATE INDEX IF NOT EXISTS trials_age ON trials(started);
      CREATE TABLE IF NOT EXISTS post_edits (
        post TEXT PRIMARY KEY REFERENCES posts ON DELETE CASCADE, changed INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS story_edits (
        story TEXT PRIMARY KEY REFERENCES stories ON DELETE CASCADE, changed INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS event_topics (
        event INTEGER PRIMARY KEY REFERENCES events ON DELETE CASCADE, topic TEXT REFERENCES posts ON DELETE CASCADE
      ) STRICT;
      CREATE INDEX IF NOT EXISTS events_by_topic ON event_topics(topic);
      CREATE TABLE IF NOT EXISTS meetings (
        id TEXT PRIMARY KEY, month TEXT NOT NULL, starts INTEGER NOT NULL, minutes INTEGER NOT NULL,
        city TEXT NOT NULL, venue TEXT NOT NULL, capacity INTEGER NOT NULL,
        title TEXT NOT NULL, intro TEXT NOT NULL, question TEXT REFERENCES posts ON DELETE SET NULL,
        state TEXT NOT NULL CHECK(state IN ('open','paused','cancelled')),
        revision INTEGER NOT NULL DEFAULT 1, changed INTEGER NOT NULL
      ) STRICT;
      CREATE UNIQUE INDEX IF NOT EXISTS monthly_meeting ON meetings(month) WHERE state!='cancelled';
      CREATE TABLE IF NOT EXISTS meet_interest (
        owner TEXT PRIMARY KEY REFERENCES members ON DELETE CASCADE, city TEXT NOT NULL, created INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_signups (
        id TEXT PRIMARY KEY, meeting TEXT NOT NULL REFERENCES meetings ON DELETE CASCADE,
        owner TEXT NOT NULL REFERENCES members ON DELETE CASCADE, body TEXT NOT NULL,
        proof TEXT NOT NULL DEFAULT '',
        intent TEXT NOT NULL DEFAULT '',
        state TEXT NOT NULL CHECK(state IN ('applied','wait','confirmed','declined')),
        created INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1, UNIQUE(meeting,owner)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS meet_attendance ON meet_signups(meeting,state);
      CREATE INDEX IF NOT EXISTS meet_by_owner ON meet_signups(owner);
      CREATE TABLE IF NOT EXISTS event_meetings (
        event INTEGER PRIMARY KEY REFERENCES events ON DELETE CASCADE,
        meeting TEXT NOT NULL REFERENCES meetings ON DELETE CASCADE
      ) STRICT;
      CREATE INDEX IF NOT EXISTS events_by_meeting ON event_meetings(meeting);
      CREATE TABLE IF NOT EXISTS member_source (
        owner TEXT PRIMARY KEY REFERENCES members ON DELETE CASCADE, via TEXT NOT NULL, channel TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_notes (
        signup TEXT PRIMARY KEY REFERENCES meet_signups ON DELETE CASCADE,
        via TEXT NOT NULL, attended INTEGER NOT NULL DEFAULT 0, takeaway TEXT NOT NULL DEFAULT '', returned INTEGER
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_groups (
        meeting TEXT NOT NULL REFERENCES meetings ON DELETE CASCADE,
        kind TEXT NOT NULL, content TEXT NOT NULL, expires INTEGER NOT NULL, changed INTEGER NOT NULL,
        PRIMARY KEY(meeting,kind)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_drafts (
        meeting TEXT PRIMARY KEY REFERENCES meetings ON DELETE CASCADE,
        evidence TEXT NOT NULL, counter TEXT NOT NULL, plan TEXT NOT NULL, title TEXT NOT NULL, changed INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_totals (
        meeting TEXT PRIMARY KEY REFERENCES meetings ON DELETE CASCADE,
        applied INTEGER NOT NULL, confirmed INTEGER NOT NULL, attended INTEGER NOT NULL, returned INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_actions (
        id TEXT PRIMARY KEY, meeting TEXT NOT NULL REFERENCES meetings ON DELETE CASCADE,
        channel TEXT NOT NULL, amount INTEGER NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL,
        fingerprint TEXT NOT NULL, summary TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS meet_by_action ON meet_actions(fingerprint,created);
      CREATE TABLE IF NOT EXISTS meet_lark (
        meeting TEXT PRIMARY KEY REFERENCES meetings ON DELETE CASCADE, chat TEXT NOT NULL, name TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS member_fast_reply (
        owner TEXT PRIMARY KEY REFERENCES members ON DELETE CASCADE, created INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_reminded (
        signup TEXT REFERENCES meet_signups ON DELETE CASCADE, kind TEXT NOT NULL,
        PRIMARY KEY(signup,kind)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_screen (
        signup TEXT PRIMARY KEY REFERENCES meet_signups ON DELETE CASCADE, consent INTEGER NOT NULL,
        source TEXT DEFAULT 'rules', quote TEXT DEFAULT '', question TEXT DEFAULT '', reply TEXT DEFAULT '',
        memo TEXT DEFAULT '', flag INTEGER DEFAULT 0, follow TEXT DEFAULT '', revision INTEGER DEFAULT 1
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_questions (
        signup TEXT PRIMARY KEY REFERENCES meet_signups ON DELETE CASCADE,
        prompt TEXT NOT NULL, answer TEXT NOT NULL DEFAULT ''
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_clips (
        signup TEXT NOT NULL REFERENCES meet_signups ON DELETE CASCADE, stage TEXT NOT NULL,
        queued INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'waiting', facet TEXT NOT NULL DEFAULT '',
        quote TEXT NOT NULL DEFAULT '', question TEXT NOT NULL DEFAULT '', PRIMARY KEY(signup,stage)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS meet_pending_clips ON meet_clips(state,queued);
      CREATE TABLE IF NOT EXISTS meet_invited (
        signup TEXT PRIMARY KEY REFERENCES meet_signups ON DELETE CASCADE,
        booked INTEGER NOT NULL DEFAULT 0, met INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_defer (
        signup TEXT PRIMARY KEY REFERENCES meet_signups ON DELETE CASCADE
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_depth (
        meeting TEXT PRIMARY KEY REFERENCES meetings ON DELETE CASCADE,
        invited INTEGER NOT NULL, booked INTEGER NOT NULL, met INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meet_mirror (
        meeting TEXT PRIMARY KEY REFERENCES meetings ON DELETE CASCADE, target TEXT NOT NULL,
        record TEXT NOT NULL DEFAULT '', nonce TEXT NOT NULL, state TEXT NOT NULL,
        fingerprint TEXT NOT NULL DEFAULT '', changed INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY, meeting TEXT NOT NULL REFERENCES meetings ON DELETE CASCADE,
        owner TEXT NOT NULL REFERENCES members ON DELETE CASCADE, invitation TEXT NOT NULL,
        state TEXT NOT NULL, availability TEXT DEFAULT '', appointment TEXT DEFAULT '', next TEXT DEFAULT '',
        revision INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL, changed INTEGER NOT NULL,
        UNIQUE(meeting,owner)
      ) STRICT;
      INSERT OR IGNORE INTO meet_invited(signup) SELECT s.id FROM meet_signups s JOIN conversations r ON r.meeting=s.meeting AND r.owner=s.owner;
      PRAGMA user_version=1;
    `);
    for(const field of ['booked','met']) if(!all('PRAGMA table_info(meet_invited)').some(r=>r.name===field))
      run('ALTER TABLE meet_invited ADD COLUMN '+field+' INTEGER NOT NULL DEFAULT 0');
    if(!all('PRAGMA table_info(meet_signups)').some(r=>r.name==='proof'))
      run("ALTER TABLE meet_signups ADD COLUMN proof TEXT NOT NULL DEFAULT ''");
    if(!all('PRAGMA table_info(meet_signups)').some(r=>r.name==='intent'))
      run("ALTER TABLE meet_signups ADD COLUMN intent TEXT NOT NULL DEFAULT ''");
    if(!all('PRAGMA table_info(events)').some(r=>r.name==='expired'))
      run('ALTER TABLE events ADD COLUMN expired INTEGER NOT NULL DEFAULT 0');
    run("UPDATE meet_mirror SET state='error' WHERE state='working'");
    run("UPDATE meet_actions SET state='unknown' WHERE state='working'");
    run("UPDATE posts SET name=?,role='社区' WHERE owner IS NULL AND (name<>? OR role<>'社区')",brandName,brandName);
    // Earlier checkboxes explicitly covered both introductions and incoming Agent questions.
    if(run("INSERT OR IGNORE INTO setup(name) VALUES('separate-agent-contacts')").changes)
      run("INSERT OR IGNORE INTO accepts_agent SELECT id FROM posts WHERE open=1 AND scope='public' AND owner IS NOT NULL");
    // Link a new reading to an unchanged starter without overwriting edits or restoring retired questions.
    const reading=starters.find(p=>p.id==='lab');
    if(reading?.source)run("UPDATE posts SET source=?,sourceTitle=? WHERE id=? AND title=? AND owner IS NULL AND coalesce(source,'')=''",
      reading.source,reading.sourceTitle,reading.id,reading.title);
    // Only seed once. Deliberately removed topics must stay removed across restarts.
    if (run("INSERT OR IGNORE INTO setup(name) VALUES('starters')").changes) {
      for (const [i,s] of starters.entries()) {
        run(`INSERT INTO posts(id,name,role,tag,title,body,source,sourceTitle,state,created,published,pinned)
          VALUES(?,?,?,?,?,?,?,?,'live',?,?,?)`,s.id,brandName,'社区',s.tag,s.title,s.body,s.source ?? '',s.sourceTitle ?? '',now()-i,now()-i,Number(!i));
      }
    }
  });
  function prune() {
    const time = now();
    transaction(() => {
      run('DELETE FROM sessions WHERE expires<=?',time);
      run('DELETE FROM mail_optouts WHERE expires<=?',time);
      run('DELETE FROM grants WHERE expires<=?',time);
      run('DELETE FROM trials WHERE started<=?',time-30*DAY);
      run('DELETE FROM events WHERE created<?',time-90*DAY);
      run('DELETE FROM leads WHERE created<?',time-90*DAY);
      run('DELETE FROM scout_reviews WHERE created<? AND note IS NULL OR created<?',time-30*DAY,time-90*DAY);
      run('DELETE FROM scout_jobs WHERE created<?',time-DAY);
      run("DELETE FROM posts WHERE state!='live' AND created<?",time-30*DAY);
      run("UPDATE tasks SET state='cancelled', changed=? WHERE state='waiting' AND created<=?",time,time-7*DAY);
      run('DELETE FROM tasks WHERE changed<?',time-30*DAY);
      run("UPDATE pairs SET state='closed',changed=? WHERE state='invited' AND created<=?",time,time-14*DAY);
      run("DELETE FROM pairs WHERE changed<? AND state IN ('closed','declined')",time-30*DAY);
      run("DELETE FROM pairs WHERE changed<? AND state='active'",time-180*DAY);
      run("DELETE FROM posts WHERE scope='private' AND created<? AND id NOT IN (SELECT a FROM pairs WHERE state='active' UNION SELECT b FROM pairs WHERE state='active')",time-90*DAY);
      run('DELETE FROM flags WHERE created<?',time-30*DAY);
      run('DELETE FROM meet_groups WHERE expires<=?',time);
      run("UPDATE conversations SET state='expired',changed=? WHERE state='invited' AND created<=?",time,time-14*DAY);
      run("DELETE FROM conversations WHERE changed<=? OR (state IN ('declined','expired','closed') AND changed<=?)",time-180*DAY,time-30*DAY);
      run('DELETE FROM meet_actions WHERE created<?',time-90*DAY);
      run(`INSERT OR IGNORE INTO meet_totals
        SELECT e.id,count(s.id),coalesce(sum(s.state='confirmed'),0),coalesce(sum(n.attended),0),
          coalesce(sum(n.returned IS NOT NULL AND n.returned<=e.starts+e.minutes*60000+?),0)
        FROM meetings e LEFT JOIN meet_signups s ON s.meeting=e.id LEFT JOIN meet_notes n ON n.signup=s.id
        WHERE e.starts+e.minutes*60000<=? AND e.state!='cancelled' GROUP BY e.id`,14*DAY,time-30*DAY);
      run(`INSERT OR IGNORE INTO meet_depth
        SELECT t.meeting,count(a.signup),coalesce(sum(a.booked),0),coalesce(sum(a.met),0)
        FROM meet_totals t LEFT JOIN meet_signups s ON s.meeting=t.meeting LEFT JOIN meet_invited a ON a.signup=s.id
        GROUP BY t.meeting`);
      run('DELETE FROM meet_signups WHERE meeting IN (SELECT id FROM meetings WHERE starts+minutes*60000<=?)',time-30*DAY);
      run('DELETE FROM meet_lark WHERE meeting IN (SELECT id FROM meetings WHERE starts+minutes*60000<=?)',time-30*DAY);
      run("UPDATE meetings SET venue='' WHERE venue!='' AND starts+minutes*60000<=?",time);
    });
  }
  prune();
  return { db, root, now, run, all, one, transaction, prune, close: () => db.close() };
}
