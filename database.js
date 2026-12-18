import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
export function initDatabase(dir) {
mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'family.sqlite');
const existing = existsSync(file);
const db = new DatabaseSync(file);
const currentVersion = db.prepare('PRAGMA user_version').get().user_version;
if (currentVersion > 16) throw new Error('Database is newer than this application. Use the latest application version.');
if (existing && currentVersion < 16) {
  const backup = path.join(dir, `before-v16-${Date.now()}.sqlite`);
  db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`);
  console.log('Saved pre-upgrade database backup in the data directory.');
}
db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS families (id INTEGER PRIMARY KEY, name TEXT NOT NULL, manager_id INTEGER UNIQUE NOT NULL REFERENCES accounts(id), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS members (id INTEGER PRIMARY KEY, family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE, email TEXT NOT NULL, UNIQUE(family_id,email));
CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY, message TEXT NOT NULL, created_at TEXT NOT NULL);`);
const additions = {
  families: { service: "TEXT NOT NULL DEFAULT 'youtube'", note: "TEXT NOT NULL DEFAULT ''", trial_date: "TEXT NOT NULL DEFAULT ''", archived_at:"TEXT NOT NULL DEFAULT ''" },
  members: { customer_name: "TEXT NOT NULL DEFAULT ''", contact: "TEXT NOT NULL DEFAULT ''", joined_at: "TEXT NOT NULL DEFAULT ''", expires_at: "TEXT NOT NULL DEFAULT ''", payment_status: "TEXT NOT NULL DEFAULT 'unpaid'", amount: 'INTEGER NOT NULL DEFAULT 0', plan_months: 'INTEGER NOT NULL DEFAULT 0', note: "TEXT NOT NULL DEFAULT ''", renewal_status: "TEXT NOT NULL DEFAULT 'not_contacted'", renewal_amount: 'INTEGER NOT NULL DEFAULT 0', renewal_paid_at: "TEXT NOT NULL DEFAULT ''", renewal_note: "TEXT NOT NULL DEFAULT ''", renewal_revision: 'INTEGER NOT NULL DEFAULT 0', declined_at: "TEXT NOT NULL DEFAULT ''", membership_status: "TEXT NOT NULL DEFAULT 'unknown'", frozen_at: "TEXT NOT NULL DEFAULT ''" },

};
db.exec('BEGIN');
try {
  for (const [table, columns] of Object.entries(additions)) {
    const known = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
    for (const [name, type] of Object.entries(columns)) if (!known.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS renewal_history (id INTEGER PRIMARY KEY, member_id INTEGER REFERENCES members(id) ON DELETE SET NULL, email TEXT NOT NULL,customer_name TEXT NOT NULL,family_name TEXT NOT NULL,old_expires_at TEXT NOT NULL,new_expires_at TEXT NOT NULL,plan_months INTEGER NOT NULL,amount INTEGER NOT NULL,paid_at TEXT NOT NULL,note TEXT NOT NULL,created_at TEXT NOT NULL,created_by TEXT NOT NULL);
  `);
  const historyColumns = new Set(db.prepare('PRAGMA table_info(renewal_history)').all().map(c => c.name));
  for (const name of ['old_purchase_at','new_purchase_at']) if (!historyColumns.has(name)) db.exec(`ALTER TABLE renewal_history ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
  if (!historyColumns.has('archive_id')) db.exec('ALTER TABLE renewal_history ADD COLUMN archive_id INTEGER');
  // Thống kê: a removed renewal keeps its row with deleted_at (not counted, not listed).
  if (!historyColumns.has('deleted_at')) db.exec("ALTER TABLE renewal_history ADD COLUMN deleted_at TEXT NOT NULL DEFAULT ''");
  if (currentVersion < 9) db.prepare("UPDATE members SET declined_at=? WHERE renewal_status='declined' AND declined_at=''").run(new Date().toISOString());
  db.exec(`CREATE TABLE IF NOT EXISTS archived_customers (id INTEGER PRIMARY KEY,original_member_id INTEGER NOT NULL,email TEXT NOT NULL,customer_name TEXT NOT NULL,family_name TEXT NOT NULL,manager_email TEXT NOT NULL,snapshot TEXT NOT NULL,archived_at TEXT NOT NULL,reason TEXT NOT NULL,restored_at TEXT,restored_by TEXT,restored_member_id INTEGER);
  CREATE TABLE IF NOT EXISTS other_purchases (id INTEGER PRIMARY KEY,product TEXT NOT NULL,customer_name TEXT NOT NULL,email TEXT NOT NULL,contact TEXT NOT NULL,joined_at TEXT NOT NULL,expires_at TEXT NOT NULL,payment_status TEXT NOT NULL,amount INTEGER NOT NULL,note TEXT NOT NULL,created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS issues(id INTEGER PRIMARY KEY,family_id INTEGER REFERENCES families(id) ON DELETE SET NULL,family_name TEXT NOT NULL,target_type TEXT NOT NULL,target_id INTEGER NOT NULL,subject_email TEXT NOT NULL,original_email TEXT NOT NULL,title TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'todo',revision INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,done_at TEXT NOT NULL DEFAULT '',resolution TEXT NOT NULL DEFAULT '',resolution_email TEXT NOT NULL DEFAULT '',resolution_note TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS audit_events(id INTEGER PRIMARY KEY,action TEXT NOT NULL,actor TEXT NOT NULL,message TEXT NOT NULL,details TEXT NOT NULL,created_at TEXT NOT NULL);`);
  const issueColumns=new Set(db.prepare('PRAGMA table_info(issues)').all().map(c=>c.name));
  for(const name of ['trial_date','reported_on'])if(!issueColumns.has(name))db.exec(`ALTER TABLE issues ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
  if(!db.prepare('PRAGMA table_info(other_purchases)').all().some(c=>c.name==='plan_months'))db.exec('ALTER TABLE other_purchases ADD COLUMN plan_months INTEGER NOT NULL DEFAULT 0');
  if(!db.prepare('PRAGMA table_info(other_purchases)').all().some(c=>c.name==='purchase_source'))db.exec("ALTER TABLE other_purchases ADD COLUMN purchase_source TEXT NOT NULL DEFAULT ''");
  if(!db.prepare('PRAGMA table_info(archived_customers)').all().some(c=>c.name==='family_archive_id'))db.exec('ALTER TABLE archived_customers ADD COLUMN family_archive_id INTEGER REFERENCES families(id)');
  db.exec(`CREATE TABLE IF NOT EXISTS vault_meta(name TEXT PRIMARY KEY,value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS vault_items(id INTEGER PRIMARY KEY AUTOINCREMENT,payload TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS vault_sessions(token_hash TEXT PRIMARY KEY,expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS vault_trial(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE,version INTEGER NOT NULL DEFAULT 0,payload TEXT NOT NULL,updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS vault_notes(item_id INTEGER PRIMARY KEY,note TEXT NOT NULL);`);
  // 0.38.0: vault_trial holds Tiện ích → Nháp trial, encrypted with the Kho key (see vault-trial.js); additive, user_version stays 16.
  if(!db.prepare('PRAGMA table_info(vault_items)').all().some(c=>c.name==='family_id'))db.exec('ALTER TABLE vault_items ADD COLUMN family_id INTEGER REFERENCES families(id)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS vault_family_link ON vault_items(family_id)');
  db.exec(`CREATE TABLE IF NOT EXISTS new_purchase_history(id INTEGER PRIMARY KEY,member_id INTEGER UNIQUE REFERENCES members(id) ON DELETE SET NULL,archive_id INTEGER,email TEXT NOT NULL,customer_name TEXT NOT NULL,contact TEXT NOT NULL,family_name TEXT NOT NULL,joined_at TEXT NOT NULL,expires_at TEXT NOT NULL,plan_months INTEGER NOT NULL,payment_status TEXT NOT NULL,amount INTEGER NOT NULL,note TEXT NOT NULL,created_at TEXT NOT NULL);`);
  if (!db.prepare('PRAGMA table_info(new_purchase_history)').all().some(c => c.name === 'deleted_at')) db.exec("ALTER TABLE new_purchase_history ADD COLUMN deleted_at TEXT NOT NULL DEFAULT ''");
  // Tra cứu & chuyển nhóm: additive tables only, so user_version stays 16 and older builds still open the file.
  db.exec(`CREATE TABLE IF NOT EXISTS family_statuses(id INTEGER PRIMARY KEY,family_id INTEGER NOT NULL UNIQUE REFERENCES families(id) ON DELETE CASCADE,status TEXT NOT NULL DEFAULT 'active',note TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,notice TEXT NOT NULL DEFAULT '',notice_at TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS family_invites(id INTEGER PRIMARY KEY,family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,label TEXT NOT NULL DEFAULT '',url TEXT NOT NULL,sent_on TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,sent_at TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS member_moves(id INTEGER PRIMARY KEY,member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,email TEXT NOT NULL,customer_name TEXT NOT NULL,from_family_id INTEGER REFERENCES families(id) ON DELETE SET NULL,from_family_name TEXT NOT NULL,from_status TEXT NOT NULL,from_note TEXT NOT NULL,to_family_id INTEGER REFERENCES families(id) ON DELETE SET NULL,to_family_name TEXT NOT NULL,invite_id INTEGER REFERENCES family_invites(id) ON DELETE SET NULL,invite_label TEXT NOT NULL DEFAULT '',state TEXT NOT NULL DEFAULT 'assigned',report_reason TEXT NOT NULL DEFAULT '',report_note TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,opened_at TEXT NOT NULL DEFAULT '',joined_at TEXT NOT NULL DEFAULT '',reported_at TEXT NOT NULL DEFAULT '',dismissed_at TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS lookup_codes(id INTEGER PRIMARY KEY,email TEXT NOT NULL UNIQUE,code TEXT NOT NULL,created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS lookup_settings(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE,value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS lookup_sessions(token_hash TEXT PRIMARY KEY,email TEXT NOT NULL,expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS lookup_attempts(name TEXT PRIMARY KEY,window_end INTEGER NOT NULL,count INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS member_moves_member ON member_moves(member_id);
  CREATE INDEX IF NOT EXISTS member_moves_invite ON member_moves(invite_id);
  CREATE TABLE IF NOT EXISTS invite_mails(id INTEGER PRIMARY KEY,family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,email TEXT NOT NULL UNIQUE,created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS invite_mails_family ON invite_mails(family_id);
  CREATE TABLE IF NOT EXISTS customer_reports(id INTEGER PRIMARY KEY,member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,email TEXT NOT NULL,family_id INTEGER REFERENCES families(id) ON DELETE SET NULL,family_name TEXT NOT NULL,reason TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,handled_at TEXT NOT NULL DEFAULT '',handled_note TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS customer_reports_member ON customer_reports(member_id);
  CREATE TABLE IF NOT EXISTS todos(id INTEGER PRIMARY KEY,text TEXT NOT NULL,due_on TEXT NOT NULL DEFAULT '',done_at TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS family_followups(id INTEGER PRIMARY KEY,family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,due_on TEXT NOT NULL DEFAULT '',action TEXT NOT NULL,until_on TEXT NOT NULL DEFAULT '',acted_at TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',hidden_at TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS family_followups_family ON family_followups(family_id);
  CREATE TABLE IF NOT EXISTS gen_mails(id INTEGER PRIMARY KEY,email TEXT NOT NULL UNIQUE,note TEXT NOT NULL DEFAULT '',url TEXT NOT NULL DEFAULT '',sent_on TEXT NOT NULL DEFAULT '',invited_by TEXT NOT NULL DEFAULT '',found_at TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,deleted_at TEXT NOT NULL DEFAULT '');`);
  // 0.50.0: Thống kê → Family đã xử lý; Xóa takes a case off the list (databases made by 0.37–0.49 lack the column).
  if(!db.prepare('PRAGMA table_info(family_followups)').all().some(column=>column.name==='hidden_at'))db.exec("ALTER TABLE family_followups ADD COLUMN hidden_at TEXT NOT NULL DEFAULT ''");
  // 0.23.0: Đã gửi tick on invite links (databases created by 0.21 lack the column).
  if(!db.prepare('PRAGMA table_info(family_invites)').all().some(column=>column.name==='sent_at'))db.exec("ALTER TABLE family_invites ADD COLUMN sent_at TEXT NOT NULL DEFAULT ''");
  // 0.26.0: links of a replaced owner are retired rather than deleted.
  if(!db.prepare('PRAGMA table_info(family_invites)').all().some(column=>column.name==='retired_at'))db.exec("ALTER TABLE family_invites ADD COLUMN retired_at TEXT NOT NULL DEFAULT ''");
  // 0.31.0: customer mails noted on a link by hand (JSON list of {email,name}).
  // 0.32.0: Gen mail made for a Family with no link yet hands each arriving link to a customer.
  if(!db.prepare('PRAGMA table_info(invite_mails)').all().some(column=>column.name==='auto_assign'))db.exec('ALTER TABLE invite_mails ADD COLUMN auto_assign INTEGER NOT NULL DEFAULT 0');
  // Thông báo cho khách: a message the shop writes for one Family, shown on top of the lookup page until removed.
  // Thông báo cho khách can carry a guide video (uploaded, see media) and a link with a note for customers to copy.
  db.exec("CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY,name TEXT NOT NULL,mime TEXT NOT NULL DEFAULT '',size INTEGER NOT NULL,received INTEGER NOT NULL DEFAULT 0,ready INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)");
  for(const column of ['notice_video','notice_link','notice_link_note'])if(!db.prepare('PRAGMA table_info(family_statuses)').all().some(c=>c.name===column))db.exec(`ALTER TABLE family_statuses ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
  for(const column of ['notice','notice_at'])if(!db.prepare('PRAGMA table_info(family_statuses)').all().some(c=>c.name===column))db.exec(`ALTER TABLE family_statuses ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
  if(!db.prepare('PRAGMA table_info(family_invites)').all().some(column=>column.name==='recipients'))db.exec("ALTER TABLE family_invites ADD COLUMN recipients TEXT NOT NULL DEFAULT ''");
  db.prepare("INSERT OR IGNORE INTO lookup_settings(name,value) VALUES ('code_salt',?)").run(randomBytes(32).toString('hex'));
  db.exec('PRAGMA user_version=16; COMMIT');
} catch (error) { db.exec('ROLLBACK'); throw error; }
return db;
}
