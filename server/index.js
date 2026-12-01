const path = require('path');
const fs = require('fs');
const express = require('express');
const crypto = require('crypto');
const { db, getSettings, setSetting, initSettings } = require('./db');
const { hashPassword, verifyPassword, signToken, authMiddleware, adminMiddleware, optionalAuth, publicUser } = require('./auth');
const { seedDatabase } = require('./seed');
const { SUBJECTS, BOARD, AVATARS, CHARACTERS, GRADES, DIFFICULTY_NAMES } = require('./board');
const { SUBJECT_CATEGORIES, QUESTION_TYPES, categoryMeta, classifyQuestion } = require('./taxonomy');
const mapsLib = require('./maps');
const eventsLib = require('./events');
const gameEngine = require('./game');

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 3210;
const DIST_DIR = path.join(__dirname, '..', 'dist');
const INDEX_FILE = path.join(DIST_DIR, 'index.html');

initSettings();
const seedInfo = seedDatabase();
console.log('Database ready:', seedInfo);

app.disable('x-powered-by');
app.use(express.json({ limit: '4mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// ---------- 前端静态资源（Vite 构建产物） ----------
app.use('/assets', express.static(path.join(DIST_DIR, 'assets'), { maxAge: '1y', immutable: true }));
app.use(express.static(DIST_DIR, { index: false }));

function sendIndex(res) {
  fs.readFile(INDEX_FILE, 'utf8', (err, html) => {
    if (err) {
      res.status(503).type('text').send('前端尚未构建：请先在项目目录运行 npm run build');
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(html);
  });
}
app.get(['/', '/index.html'], (req, res) => sendIndex(res));

// ---------- 公共元数据 ----------
app.get('/api/meta', (req, res) => {
  const settings = getSettings();
  const categories = {};
  for (const [subject, list] of Object.entries(SUBJECT_CATEGORIES)) {
    const rows = db
      .prepare('SELECT category, COUNT(*) c FROM questions WHERE subject = ? AND active = 1 GROUP BY category')
      .all(subject);
    const byKey = {};
    for (const row of rows) byKey[row.category] = row.c;
    categories[subject] = list.map((c) => ({ ...c, count: byKey[c.key] || 0 }));
  }
  res.json({
    siteName: settings.siteName,
    announcement: settings.announcement,
    subjects: SUBJECTS,
    categories,
    questionTypes: QUESTION_TYPES,
    board: BOARD,
    maps: mapsLib.listActiveMaps(),
    themes: mapsLib.themesMeta(),
    mapSizes: {
      min: mapsLib.STEP_MIN,
      max: mapsLib.STEP_MAX,
      default: mapsLib.STEP_DEFAULT,
      presets: mapsLib.STEP_PRESETS,
    },
    levels: mapsLib.LEVELS,
    maxLevel: mapsLib.MAX_LEVEL,
    landTypes: Object.values(mapsLib.LAND_TYPES),
    avatars: AVATARS,
    characters: CHARACTERS,
    grades: GRADES,
    difficultyNames: DIFFICULTY_NAMES,
    settings: {
      startingPoints: settings.startingPoints,
      defaultRounds: settings.defaultRounds,
      defaultBots: settings.defaultBots,
      questionTime: settings.questionTime,
      enableEvents: settings.enableEvents,
      rewards: {
        1: settings.rewardEasy,
        2: settings.rewardMedium,
        3: settings.rewardHard,
      },
    },
  });
});

app.get('/api/maps', (req, res) => {
  res.json({
    maps: mapsLib.listActiveMaps(),
    themes: mapsLib.themesMeta(),
    sizes: mapsLib.STEP_PRESETS,
    steps: { min: mapsLib.STEP_MIN, max: mapsLib.STEP_MAX, default: mapsLib.STEP_DEFAULT },
  });
});

// ---------- 登录限流 ----------
const loginAttempts = new Map();
function loginLimiter(req, res, next) {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const list = (loginAttempts.get(key) || []).filter((t) => now - t < 5 * 60 * 1000);
  if (list.length >= 30) return res.status(429).json({ error: '尝试次数太多，请 5 分钟后再试' });
  list.push(now);
  loginAttempts.set(key, list);
  next();
}

// ---------- 认证 ----------
app.post('/api/auth/register', loginLimiter, (req, res) => {
  const { username, password, displayName, grade, avatar } = req.body || {};
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(String(username || ''))) {
    return res.status(400).json({ error: '用户名需为 3-20 位字母、数字或下划线' });
  }
  if (!password || String(password).length < 6) return res.status(400).json({ error: '密码至少 6 位' });
  const name = String(displayName || '').trim();
  if (!name || name.length > 12) return res.status(400).json({ error: '昵称需为 1-12 个字符' });
  const g = parseInt(grade, 10);
  if (!GRADES.includes(g)) return res.status(400).json({ error: '请选择 1-6 年级' });
  const av = AVATARS.includes(avatar) ? avatar : '🦊';
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (exists) return res.status(409).json({ error: '这个用户名已经被使用了' });
  const info = db
    .prepare('INSERT INTO users (username, password_hash, display_name, avatar, grade) VALUES (?, ?, ?, ?, ?)')
    .run(username, hashPassword(String(password)), name, av, g);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
  res.json({ token: signToken(user.id), user: publicUser(user) });
});

app.post('/api/auth/login', loginLimiter, (req, res) => {
  const { username, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || '').trim());
  if (!user || !verifyPassword(String(password || ''), user.password_hash)) {
    return res.status(401).json({ error: '用户名或密码不正确' });
  }
  db.prepare("UPDATE users SET last_login = datetime('now','localtime') WHERE id = ?").run(user.id);
  res.json({ token: signToken(user.id), user: publicUser(user) });
});

app.get('/api/auth/me', authMiddleware, (req, res) => {
  const active = gameEngine.getActiveGame(req.user.id);
  res.json({
    user: publicUser(req.user),
    activeGame: active
      ? {
          id: active.id,
          grade: active.grade,
          rounds: active.rounds,
          mapId: active.map_id,
          mapName: active.map_name,
          mapSize: active.map_size,
          createdAt: active.created_at,
        }
      : null,
  });
});

app.put('/api/auth/profile', authMiddleware, (req, res) => {
  const { displayName, avatar, grade } = req.body || {};
  const name = String(displayName || '').trim();
  if (!name || name.length > 12) return res.status(400).json({ error: '昵称需为 1-12 个字符' });
  const g = parseInt(grade, 10);
  if (!GRADES.includes(g)) return res.status(400).json({ error: '请选择 1-6 年级' });
  const av = AVATARS.includes(avatar) ? avatar : req.user.avatar;
  db.prepare('UPDATE users SET display_name = ?, avatar = ?, grade = ? WHERE id = ?').run(name, av, g, req.user.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/password', authMiddleware, (req, res) => {
  const { oldPassword, newPassword } = req.body || {};
  if (!verifyPassword(String(oldPassword || ''), req.user.password_hash)) {
    return res.status(400).json({ error: '原密码不正确' });
  }
  if (!newPassword || String(newPassword).length < 6) return res.status(400).json({ error: '新密码至少 6 位' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(newPassword)), req.user.id);
  res.json({ ok: true });
});

// ---------- 游戏 ----------
app.post('/api/games', authMiddleware, (req, res) => {
  const settings = getSettings();
  const { gameId } = gameEngine.createGame(req.user, req.body || {}, settings);
  const row = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  res.json(gameEngine.getGameForClient(row));
});

app.get('/api/games/active', authMiddleware, (req, res) => {
  const row = gameEngine.getActiveGame(req.user.id);
  if (!row) return res.json({ game: null, state: null });
  res.json(gameEngine.getGameForClient(row));
});

app.get('/api/games/history', authMiddleware, (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  res.json({ games: gameEngine.getHistory(req.user.id, limit) });
});

app.get('/api/games/:id', authMiddleware, (req, res) => {
  const row = gameEngine.loadOwnedGame(req.user.id, parseInt(req.params.id, 10));
  res.json(gameEngine.getGameForClient(row));
});

app.get('/api/games/:id/summary', authMiddleware, (req, res) => {
  res.json(gameEngine.getGameSummary(req.user.id, parseInt(req.params.id, 10)));
});

function withGame(req, res, action) {
  const row = gameEngine.loadOwnedGame(req.user.id, parseInt(req.params.id, 10));
  if (row.status !== 'playing') {
    return res.status(400).json({ error: row.status === 'finished' ? '这局游戏已经结束了' : '这局游戏已经结束或放弃' });
  }
  const state = JSON.parse(row.state);
  const settings = getSettings();
  const result = action(row, state, settings);
  gameEngine.saveGame(row, state);
  res.json({
    ...result,
    state: gameEngine.sanitizeState(state),
    gameStatus: state.phase === 'finished' ? 'finished' : 'playing',
  });
}

app.post('/api/games/:id/answer', authMiddleware, (req, res, next) => {
  try {
    withGame(req, res, (row, state, settings) => {
      const result = gameEngine.answerQuestion(row, state, req.body.choice, settings);
      return result;
    });
  } catch (e) {
    next(e);
  }
});

app.post('/api/games/:id/roll', authMiddleware, (req, res, next) => {
  try {
    withGame(req, res, (row, state, settings) => gameEngine.rollForPlayer(row, state, settings));
  } catch (e) {
    next(e);
  }
});

app.post('/api/games/:id/buy', authMiddleware, (req, res, next) => {
  try {
    withGame(req, res, (row, state, settings) => gameEngine.buyOrPass(row, state, !!req.body.buy, settings));
  } catch (e) {
    next(e);
  }
});

app.post('/api/games/:id/upgrade', authMiddleware, (req, res, next) => {
  try {
    withGame(req, res, (row, state, settings) => gameEngine.upgradeOrPass(row, state, !!req.body.upgrade, settings));
  } catch (e) {
    next(e);
  }
});

app.post('/api/games/:id/ack', authMiddleware, (req, res, next) => {
  try {
    withGame(req, res, (row, state, settings) => gameEngine.acknowledge(row, state, settings));
  } catch (e) {
    next(e);
  }
});

app.post('/api/games/:id/bot-turn', authMiddleware, (req, res, next) => {
  try {
    const row = gameEngine.loadOwnedGame(req.user.id, parseInt(req.params.id, 10));
    if (row.status !== 'playing') return res.status(400).json({ error: '这局游戏已经结束' });
    const state = JSON.parse(row.state);
    if (state.phase === 'finished') return res.json({ timeline: [], state: gameEngine.sanitizeState(state), gameStatus: 'finished' });
    if (!state.players[state.current].isBot) return res.status(400).json({ error: '现在轮到你了' });
    const settings = getSettings();
    const timeline = gameEngine.runBotTurn(row, state, settings);
    gameEngine.saveGame(row, state);
    res.json({
      timeline,
      state: gameEngine.sanitizeState(state),
      gameStatus: state.phase === 'finished' ? 'finished' : 'playing',
    });
  } catch (e) {
    next(e);
  }
});

app.post('/api/games/:id/quit', authMiddleware, (req, res) => {
  gameEngine.abandonGame(req.user.id, parseInt(req.params.id, 10));
  res.json({ ok: true });
});

// ---------- 排行榜 ----------
app.get('/api/leaderboard', optionalAuth, (req, res) => {
  const sort = ['wins', 'score', 'accuracy'].includes(req.query.sort) ? req.query.sort : 'wins';
  const order =
    sort === 'score'
      ? 'best_score DESC, wins DESC, win_rate DESC'
      : sort === 'accuracy'
        ? 'accuracy DESC, total_answers DESC, wins DESC'
        : 'wins DESC, win_rate DESC, best_score DESC';
  const rows = db
    .prepare(`
      SELECT id, display_name, avatar, grade, games_played, wins, best_score, total_score,
        correct_answers, total_answers,
        ROUND(wins * 100.0 / games_played, 1) AS win_rate,
        ROUND(correct_answers * 100.0 / NULLIF(total_answers, 0), 1) AS accuracy
      FROM users
      WHERE role = 'player' AND games_played > 0
      ORDER BY ${order}
      LIMIT 100
    `)
    .all();
  rows.forEach((row, i) => {
    row.rank = i + 1;
  });
  const totals = db
    .prepare(`
      SELECT (SELECT COUNT(*) FROM users WHERE role = 'player') AS players,
             (SELECT COUNT(*) FROM games WHERE status = 'finished') AS games,
             (SELECT COUNT(*) FROM questions WHERE active = 1) AS questions,
             (SELECT COUNT(*) FROM answers) AS answers
    `)
    .get();
  const myRank = req.user ? rows.find((r) => r.id === req.user.id) : null;
  res.json({ leaderboard: rows, sort, totals, me: myRank ? myRank.rank : null });
});

// ---------- 管理后台 ----------
const admin = express.Router();
admin.use(adminMiddleware);

admin.get('/overview', (req, res) => {
  const userCount = db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'player'").get().c;
  const questionCount = db.prepare('SELECT COUNT(*) c FROM questions').get().c;
  const activeQuestions = db.prepare('SELECT COUNT(*) c FROM questions WHERE active = 1').get().c;
  const finishedGames = db.prepare("SELECT COUNT(*) c FROM games WHERE status = 'finished'").get().c;
  const playingGames = db.prepare("SELECT COUNT(*) c FROM games WHERE status = 'playing'").get().c;
  const answerStats = db.prepare('SELECT COUNT(*) total, COALESCE(SUM(correct), 0) correct FROM answers').get();
  const newUsers = db.prepare("SELECT COUNT(*) c FROM users WHERE created_at >= datetime('now','-7 days')").get().c;
  const byGrade = db.prepare('SELECT grade, COUNT(*) count FROM questions GROUP BY grade ORDER BY grade').all();
  const bySubject = db
    .prepare(`
      SELECT subject, COUNT(*) count,
        (SELECT COUNT(*) FROM answers a JOIN questions q2 ON q2.id = a.question_id WHERE q2.subject = questions.subject AND a.correct = 1) AS correct,
        (SELECT COUNT(*) FROM answers a JOIN questions q2 ON q2.id = a.question_id WHERE q2.subject = questions.subject) AS answered
      FROM questions GROUP BY subject
    `)
    .all();
  const recentGames = db
    .prepare(`
      SELECT g.id, g.grade, g.status, g.final_score, g.rank, g.map_name, g.map_size, g.created_at, g.finished_at,
        u.display_name, u.avatar
      FROM games g JOIN users u ON u.id = g.user_id
      ORDER BY g.id DESC LIMIT 10
    `)
    .all();
  res.json({
    userCount,
    questionCount,
    activeQuestions,
    finishedGames,
    playingGames,
    newUsers,
    answers: answerStats.total,
    accuracy: answerStats.total ? Math.round((answerStats.correct / answerStats.total) * 1000) / 10 : 0,
    byGrade,
    bySubject,
    recentGames,
  });
});

function normalizeQuestionInput(body) {
  const grade = parseInt(body.grade, 10);
  if (!GRADES.includes(grade)) throw new Error('年级需为 1-6');
  const subjectAliases = { 数学: 'math', 语文: 'chinese', 英语: 'english', 科学: 'science' };
  const subject = subjectAliases[body.subject] || body.subject;
  if (!SUBJECTS[subject]) throw new Error('学科不正确');
  const difficultyAliases = { 简单: 1, 中等: 2, 困难: 3, 挑战: 3, easy: 1, medium: 2, hard: 3 };
  const difficulty = parseInt(body.difficulty, 10) || difficultyAliases[body.difficulty];
  if (![1, 2, 3].includes(difficulty)) throw new Error('难度需为 1-3');
  const typeAliases = { 单选: 'choice', 单选题: 'choice', 选择: 'choice', 判断题: 'judge', 判断: 'judge', 判断对错: 'judge' };
  const typeRaw = String(body.type || 'choice').trim();
  const type = typeAliases[typeRaw] || typeRaw;
  if (!QUESTION_TYPES[type]) throw new Error('题型需为 choice 或 judge');
  const question = String(body.question || '').trim();
  if (question.length < 2) throw new Error('题干不能为空');
  let rawOptions = body.options;
  if (typeof rawOptions === 'string') {
    const trimmed = rawOptions.trim();
    if (trimmed.startsWith('[')) {
      try {
        rawOptions = JSON.parse(trimmed);
      } catch {
        throw new Error('选项 JSON 格式不正确');
      }
    } else {
      rawOptions = trimmed.split(/\||\n/);
    }
  }
  if (!Array.isArray(rawOptions)) throw new Error('选项格式不正确');
  const options = rawOptions.map((o) => String(o).trim()).filter(Boolean);
  const expectedOptions = type === 'judge' ? 2 : 4;
  if (options.length !== expectedOptions) {
    throw new Error(type === 'judge' ? '判断题必须提供 2 个选项（正确、错误）' : '必须提供 4 个选项');
  }
  if (new Set(options).size !== options.length) throw new Error('选项不能重复');
  let answer = body.answer;
  if (typeof answer === 'string') {
    const a = answer.trim();
    if (/^[A-Da-d]$/.test(a)) answer = a.toUpperCase().charCodeAt(0) - 65;
    else if (options.includes(a)) answer = options.indexOf(a);
    else answer = parseInt(a, 10);
  }
  answer = parseInt(answer, 10);
  if (!Number.isInteger(answer) || answer < 0 || answer >= expectedOptions) {
    throw new Error(`正确答案索引需为 0-${expectedOptions - 1}`);
  }
  const explanation = String(body.explanation || '').slice(0, 500);
  const categoryRaw = String(body.category || '').trim();
  if (categoryRaw && !categoryMeta(subject, categoryRaw)) throw new Error('题目分类不正确');
  const category = categoryRaw || classifyQuestion(subject, question, explanation);
  const active = body.active === undefined ? 1 : body.active ? 1 : 0;
  return { grade, subject, difficulty, question, options, answer, explanation, category, type, active };
}

admin.get('/questions', (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(req.query.pageSize, 10) || 20));
  const where = [];
  const params = [];
  if (req.query.grade) {
    where.push('grade = ?');
    params.push(parseInt(req.query.grade, 10));
  }
  if (req.query.subject) {
    where.push('subject = ?');
    params.push(req.query.subject);
  }
  if (req.query.difficulty) {
    where.push('difficulty = ?');
    params.push(parseInt(req.query.difficulty, 10));
  }
  if (req.query.category) {
    where.push('category = ?');
    params.push(req.query.category);
  }
  if (req.query.type && QUESTION_TYPES[req.query.type]) {
    where.push('type = ?');
    params.push(req.query.type);
  }
  if (req.query.active === '0' || req.query.active === '1') {
    where.push('active = ?');
    params.push(parseInt(req.query.active, 10));
  }
  if (req.query.q) {
    where.push('(question LIKE ? OR explanation LIKE ?)');
    params.push(`%${req.query.q}%`, `%${req.query.q}%`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) c FROM questions ${whereSql}`).get(...params).c;
  const rows = db
    .prepare(`SELECT * FROM questions ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize)
    .map((row) => ({ ...row, options: JSON.parse(row.options) }));
  res.json({ questions: rows, total, page, pageSize, pages: Math.ceil(total / pageSize) });
});

admin.post('/questions', (req, res, next) => {
  try {
    const q = normalizeQuestionInput(req.body || {});
    const info = db
      .prepare(
        'INSERT INTO questions (grade, subject, difficulty, question, options, answer, explanation, category, type, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        q.grade,
        q.subject,
        q.difficulty,
        q.question,
        JSON.stringify(q.options),
        q.answer,
        q.explanation,
        q.category,
        q.type,
        q.active
      );
    res.json({ question: db.prepare('SELECT * FROM questions WHERE id = ?').get(Number(info.lastInsertRowid)) });
  } catch (e) {
    next(e);
  }
});

admin.put('/questions/:id', (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const exists = db.prepare('SELECT id FROM questions WHERE id = ?').get(id);
    if (!exists) return res.status(404).json({ error: '题目不存在' });
    const q = normalizeQuestionInput(req.body || {});
    db.prepare(`
      UPDATE questions SET grade = ?, subject = ?, difficulty = ?, question = ?, options = ?, answer = ?,
        explanation = ?, category = ?, type = ?, active = ?, updated_at = datetime('now','localtime') WHERE id = ?
    `).run(
      q.grade,
      q.subject,
      q.difficulty,
      q.question,
      JSON.stringify(q.options),
      q.answer,
      q.explanation,
      q.category,
      q.type,
      q.active,
      id
    );
    res.json({ question: db.prepare('SELECT * FROM questions WHERE id = ?').get(id) });
  } catch (e) {
    next(e);
  }
});

admin.delete('/questions/:id', (req, res) => {
  db.prepare('DELETE FROM questions WHERE id = ?').run(parseInt(req.params.id, 10));
  res.json({ ok: true });
});

admin.post('/questions/import', (req, res, next) => {
  try {
    const items = Array.isArray(req.body) ? req.body : req.body.items;
    if (!Array.isArray(items)) return res.status(400).json({ error: '请提供题目数组' });
    const insert = db.prepare(
      'INSERT INTO questions (grade, subject, difficulty, question, options, answer, explanation, category, type, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const errors = [];
    let imported = 0;
    db.exec('BEGIN');
    try {
      items.forEach((item, index) => {
        try {
          const q = normalizeQuestionInput(item);
          insert.run(
            q.grade,
            q.subject,
            q.difficulty,
            q.question,
            JSON.stringify(q.options),
            q.answer,
            q.explanation,
            q.category,
            q.type,
            q.active
          );
          imported++;
        } catch (e) {
          errors.push({ index, error: e.message });
        }
      });
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    res.json({ imported, failed: errors.length, errors: errors.slice(0, 20) });
  } catch (e) {
    next(e);
  }
});

admin.get('/questions/export', (req, res) => {
  const rows = db
    .prepare('SELECT grade, subject, difficulty, question, options, answer, explanation, category, type, active FROM questions ORDER BY id')
    .all();
  res.setHeader('Content-Disposition', 'attachment; filename="brainopoly-questions.json"');
  res.json(rows.map((r) => ({ ...r, options: JSON.parse(r.options) })));
});

const SETTING_RULES = {
  siteName: { type: 'string', max: 30 },
  announcement: { type: 'string', max: 200 },
  startingPoints: { type: 'int', min: 50, max: 1000 },
  rewardEasy: { type: 'int', min: 5, max: 100 },
  rewardMedium: { type: 'int', min: 5, max: 150 },
  rewardHard: { type: 'int', min: 5, max: 200 },
  rentRate: { type: 'float', min: 0.1, max: 0.6 },
  startBonus: { type: 'int', min: 0, max: 100 },
  defaultRounds: { type: 'int', min: 3, max: 20 },
  defaultBots: { type: 'int', min: 1, max: 3 },
  questionTime: { type: 'int', min: 10, max: 120 },
  enableEvents: { type: 'bool' },
  eventRiskRate: { type: 'float', min: 0, max: 0.5 },
  streakEnabled: { type: 'bool' },
  streakLength: { type: 'int', min: 2, max: 10 },
  streakBonus: { type: 'int', min: 0, max: 100 },
  botSkill: { type: 'float', min: 0.3, max: 0.95 },
};

admin.get('/settings', (req, res) => {
  res.json({ settings: getSettings() });
});

admin.put('/settings', (req, res) => {
  const input = req.body || {};
  const errors = [];
  const updates = {};
  for (const [key, value] of Object.entries(input)) {
    const rule = SETTING_RULES[key];
    if (!rule) continue;
    if (rule.type === 'bool') {
      updates[key] = value ? true : false;
    } else if (rule.type === 'int' || rule.type === 'float') {
      const n = Number(value);
      if (!Number.isFinite(n) || n < rule.min || n > rule.max) {
        errors.push(`${key} 需在 ${rule.min} 到 ${rule.max} 之间`);
      } else {
        updates[key] = rule.type === 'int' ? Math.round(n) : Math.round(n * 100) / 100;
      }
    } else {
      const s = String(value).trim();
      if (s.length > rule.max) errors.push(`${key} 最长 ${rule.max} 字`);
      else updates[key] = s;
    }
  }
  if (errors.length) return res.status(400).json({ error: errors.join('；') });
  for (const [key, value] of Object.entries(updates)) setSetting(key, value);
  res.json({ settings: getSettings() });
});

admin.get('/users', (req, res) => {
  const q = String(req.query.q || '').trim();
  const params = [];
  let where = '';
  if (q) {
    where = 'WHERE username LIKE ? OR display_name LIKE ?';
    params.push(`%${q}%`, `%${q}%`);
  }
  const rows = db
    .prepare(`
      SELECT id, username, display_name, avatar, grade, role, games_played, wins, best_score, total_score,
        correct_answers, total_answers, created_at, last_login,
        ROUND(wins * 100.0 / NULLIF(games_played, 0), 1) AS win_rate,
        ROUND(correct_answers * 100.0 / NULLIF(total_answers, 0), 1) AS accuracy
      FROM users ${where} ORDER BY id ASC
    `)
    .all(...params);
  res.json({ users: rows });
});

admin.put('/users/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: '用户不存在' });
  const { role, grade, displayName } = req.body || {};
  if (role && !['player', 'admin'].includes(role)) return res.status(400).json({ error: '角色不正确' });
  if (role === 'player' && user.role === 'admin') {
    const admins = db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'admin'").get().c;
    if (admins <= 1) return res.status(400).json({ error: '至少要保留一名管理员' });
  }
  const g = grade ? parseInt(grade, 10) : user.grade;
  if (!GRADES.includes(g)) return res.status(400).json({ error: '年级不正确' });
  const name = displayName ? String(displayName).trim().slice(0, 12) : user.display_name;
  db.prepare('UPDATE users SET role = ?, grade = ?, display_name = ? WHERE id = ?').run(role || user.role, g, name || user.display_name, id);
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)) });
});

admin.post('/users/:id/reset-password', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: '用户不存在' });
  const password = String(req.body.password || crypto.randomInt(100000, 999999));
  if (password.length < 6) return res.status(400).json({ error: '密码至少 6 位' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
  res.json({ ok: true, password });
});

admin.get('/games', (req, res) => {
  const rows = db
    .prepare(`
      SELECT g.id, g.grade, g.rounds, g.status, g.final_score, g.rank, g.map_name, g.map_size, g.created_at, g.finished_at,
        u.username, u.display_name, u.avatar
      FROM games g JOIN users u ON u.id = g.user_id
      ORDER BY g.id DESC LIMIT 50
    `)
    .all();
  res.json({ games: rows });
});

/* ---------- 地图库 ---------- */
admin.get('/maps', (req, res) => {
  res.json({
    maps: mapsLib.listAllMaps(),
    themes: mapsLib.themesMeta(),
    sizes: mapsLib.STEP_PRESETS,
    steps: { min: mapsLib.STEP_MIN, max: mapsLib.STEP_MAX, default: mapsLib.STEP_DEFAULT },
    levels: mapsLib.LEVELS,
    landTypes: Object.values(mapsLib.LAND_TYPES),
  });
});

admin.get('/maps/:id', (req, res) => {
  const map = mapsLib.getMapById(parseInt(req.params.id, 10));
  if (!map) return res.status(404).json({ error: '地图不存在' });
  res.json({ map });
});

admin.post('/maps/generate', (req, res, next) => {
  try {
    const { theme, size, steps, count, name } = req.body || {};
    if (!mapsLib.THEME_MAP[theme]) return res.status(400).json({ error: '请选择有效的地图主题' });
    const raw = steps === undefined ? size : steps;
    const n = mapsLib.normalizeSteps(raw);
    if (!Number.isFinite(parseInt(raw, 10))) {
      return res.status(400).json({ error: `请填写路径步数（${mapsLib.STEP_MIN}-${mapsLib.STEP_MAX}）` });
    }
    const num = Math.min(20, Math.max(1, parseInt(count, 10) || 1));
    const maps = [];
    for (let i = 0; i < num; i++) {
      const baseName = name ? String(name).trim() : '';
      const finalName = baseName ? (num > 1 ? `${baseName} #${i + 1}` : baseName) : '';
      maps.push(mapsLib.createMap({ theme, steps: n, name: finalName, createdBy: req.user.id }));
    }
    res.json({ created: maps.length, maps, steps: n });
  } catch (e) {
    next(e);
  }
});

admin.put('/maps/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = mapsLib.getMapRow(id);
  if (!row) return res.status(404).json({ error: '地图不存在' });
  const { name, active } = req.body || {};
  if (name !== undefined) {
    const trimmed = String(name).trim();
    if (!trimmed) return res.status(400).json({ error: '地图名称不能为空' });
    if (trimmed.length > 40) return res.status(400).json({ error: '地图名称最长 40 个字符' });
    const dup = db.prepare('SELECT id FROM maps WHERE name = ? AND id != ?').get(trimmed, id);
    if (dup) return res.status(400).json({ error: '已经有一张同名地图了' });
  }
  if (active === false || active === 0) {
    const activeCount = db.prepare('SELECT COUNT(*) c FROM maps WHERE active = 1').get().c;
    if (row.active && activeCount <= 1) return res.status(400).json({ error: '至少要保留一张启用的地图' });
  }
  db.prepare(`
    UPDATE maps SET name = ?, active = ?, updated_at = datetime('now','localtime') WHERE id = ?
  `).run(
    name !== undefined ? String(name).trim() : row.name,
    active === undefined ? row.active : active ? 1 : 0,
    id
  );
  res.json({ map: mapsLib.getMapById(id) });
});

admin.delete('/maps/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = mapsLib.getMapRow(id);
  if (!row) return res.status(404).json({ error: '地图不存在' });
  if (row.active) {
    const activeCount = db.prepare('SELECT COUNT(*) c FROM maps WHERE active = 1').get().c;
    if (activeCount <= 1) return res.status(400).json({ error: '至少要保留一张启用的地图' });
  }
  db.prepare('DELETE FROM maps WHERE id = ?').run(id);
  res.json({ ok: true });
});

/* ---------- 事件库 ---------- */
admin.get('/events', (req, res) => {
  const type = String(req.query.type || '');
  const theme = req.query.theme === undefined ? undefined : String(req.query.theme);
  res.json({
    events: eventsLib.listEvents({ type, theme }),
    themes: mapsLib.themesMeta(),
    riskRate: getSettings().eventRiskRate,
  });
});

admin.post('/events', (req, res) => {
  try {
    res.json({ event: eventsLib.createEvent(req.body || {}) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

admin.put('/events/:id', (req, res) => {
  try {
    res.json({ event: eventsLib.updateEvent(parseInt(req.params.id, 10), req.body || {}) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

admin.delete('/events/:id', (req, res) => {
  const ok = eventsLib.deleteEvent(parseInt(req.params.id, 10));
  if (!ok) return res.status(404).json({ error: '事件不存在' });
  res.json({ ok: true });
});

app.use('/api/admin', admin);

// ---------- 前端 ----------
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  if (/\.[a-z0-9]+$/i.test(req.path)) return next();
  sendIndex(res);
});

// ---------- 错误处理 ----------
app.use((err, req, res, next) => {
  if (err instanceof gameEngine.GameError) return res.status(err.status || 400).json({ error: err.message });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: '请求数据格式不正确' });
  console.error(err);
  res.status(500).json({ error: '服务器开小差了，请稍后再试' });
});

app.use('/api', (req, res) => res.status(404).json({ error: '接口不存在' }));

app.listen(PORT, () => {
  console.log(`知识大富翁 running at http://localhost:${PORT}`);
});
