const { db } = require('./db');
const { THEME_MAP } = require('./maps');
const { buildDefaultEvents } = require('./seed/eventData');

const EVENT_TYPES = ['positive', 'negative'];
const MAX_POINTS = 200;

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function seedEvents() {
  if (db.prepare('SELECT COUNT(*) AS c FROM events').get().c > 0) return 0;
  const rows = buildDefaultEvents();
  const insert = db.prepare(`
    INSERT INTO events (type, theme, icon, title, text, points, active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);
  db.exec('BEGIN');
  try {
    for (const row of rows) {
      insert.run(row.type, row.theme, row.icon, row.title, row.text, row.points);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return rows.length;
}

function listEvents({ type = '', theme } = {}) {
  const clauses = [];
  const params = [];
  if (EVENT_TYPES.includes(type)) {
    clauses.push('type = ?');
    params.push(type);
  }
  if (theme === 'generic') {
    clauses.push("theme = ''");
  } else if (theme) {
    clauses.push('theme = ?');
    params.push(String(theme));
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return db.prepare(`SELECT * FROM events ${where} ORDER BY type DESC, theme ASC, id ASC`).all(...params);
}

function getEvent(id) {
  return db.prepare('SELECT * FROM events WHERE id = ?').get(id) || null;
}

function normalizeEventInput(body) {
  const type = EVENT_TYPES.includes(body.type) ? body.type : null;
  if (!type) throw new Error('事件类型需为正面或负面');
  const rawTheme = String(body.theme || '').trim();
  const theme = rawTheme === 'generic' ? '' : rawTheme;
  if (theme && !THEME_MAP[theme]) throw new Error('地图主题不正确');
  const icon = String(body.icon || '✨').trim().slice(0, 4) || '✨';
  const title = String(body.title || '').trim();
  if (title.length < 2 || title.length > 20) throw new Error('事件标题需为 2-20 个字符');
  const text = String(body.text || '').trim();
  if (text.length < 2 || text.length > 80) throw new Error('事件文案需为 2-80 个字符');
  const amount = clamp(Math.abs(parseInt(body.points, 10) || 0), 1, MAX_POINTS);
  if (!amount) throw new Error('积分值需为 1-200 的正数');
  const active = body.active === undefined ? 1 : body.active ? 1 : 0;
  return { type, theme, icon, title, text, points: type === 'positive' ? amount : -amount, active };
}

function createEvent(input) {
  const event = normalizeEventInput(input);
  const info = db
    .prepare(`
      INSERT INTO events (type, theme, icon, title, text, points, active)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(event.type, event.theme, event.icon, event.title, event.text, event.points, event.active);
  return getEvent(Number(info.lastInsertRowid));
}

function updateEvent(id, input) {
  if (!getEvent(id)) throw new Error('事件不存在');
  const event = normalizeEventInput(input);
  db.prepare(`
    UPDATE events SET type = ?, theme = ?, icon = ?, title = ?, text = ?, points = ?, active = ?,
      updated_at = datetime('now','localtime')
    WHERE id = ?
  `).run(event.type, event.theme, event.icon, event.title, event.text, event.points, event.active, id);
  return getEvent(id);
}

function deleteEvent(id) {
  return db.prepare('DELETE FROM events WHERE id = ?').run(id).changes > 0;
}

function pickEvent(type, theme, excludeId) {
  const params = [theme];
  let sql = "SELECT * FROM events WHERE active = 1 AND type = ? AND (theme = '' OR theme = ?)";
  if (excludeId) {
    sql += ' AND id != ?';
    params.push(excludeId);
  }
  let pool = db.prepare(sql).all(type, ...params);
  if (!pool.length) pool = db.prepare('SELECT * FROM events WHERE active = 1 AND type = ?').all(type);
  if (!pool.length) return null;
  return pool[Math.floor(Math.random() * pool.length)];
}

function pickPositiveEvent(theme, excludeId) {
  return pickEvent('positive', theme || '', excludeId);
}

function pickNegativeEvent(theme) {
  return pickEvent('negative', theme || '', null);
}

module.exports = {
  EVENT_TYPES,
  seedEvents,
  listEvents,
  getEvent,
  createEvent,
  updateEvent,
  deleteEvent,
  pickPositiveEvent,
  pickNegativeEvent,
};
