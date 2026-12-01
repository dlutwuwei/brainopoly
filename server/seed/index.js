const { db, initSettings } = require('../db');
const { hashPassword } = require('../auth');
const { CHINESE, ENGLISH, SCIENCE, buildMathQuestions } = require('./questionData');
const { EXTRA_QUESTIONS } = require('./questionPack');
const { CATEGORY_EXTRAS, JUDGE_QUESTIONS } = require('./extraPack');
const { classifyQuestion } = require('../taxonomy');
const { seedDefaultMaps } = require('../maps');
const { seedEvents } = require('../events');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildQuestion(grade, subject, difficulty, text, correct, wrongs, explanation, category) {
  const wrongsUnique = [...new Set(wrongs.filter((w) => w !== correct))];
  if (wrongsUnique.length < 3) return null;
  const options = [correct, ...wrongsUnique.slice(0, 3)];
  const rand = mulberry32(hashString(`${subject}|${grade}|${text}`));
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  const answer = options.indexOf(correct);
  return {
    grade,
    subject,
    difficulty,
    question: text,
    options,
    answer,
    explanation: explanation || '',
    category: category || classifyQuestion(subject, text, explanation || ''),
    type: 'choice',
  };
}

function buildJudgeQuestion(grade, subject, difficulty, statement, isTrue, explanation, category) {
  const options = ['正确', '错误'];
  return {
    grade,
    subject,
    difficulty,
    question: statement,
    options,
    answer: isTrue ? 0 : 1,
    explanation: explanation || '',
    category: category || classifyQuestion(subject, statement, explanation || ''),
    type: 'judge',
  };
}

function expandFlat(list, subject) {
  const out = [];
  for (const row of list) {
    const [grade, difficulty, q, correct, wrongs, e, category] = row;
    const item = buildQuestion(grade, subject, difficulty, q, correct, wrongs, e, category);
    if (item) out.push(item);
  }
  return out;
}

function collectBaseQuestions() {
  const out = [...expandFlat(CHINESE, 'chinese'), ...expandFlat(ENGLISH, 'english'), ...expandFlat(SCIENCE, 'science')];
  for (const row of buildMathQuestions()) {
    const item = buildQuestion(
      row.grade,
      'math',
      row.difficulty,
      row.q,
      row.correct,
      row.wrong,
      row.e,
      row.category
    );
    if (item) out.push(item);
  }
  return dedupeQuestions(out);
}

function collectPackQuestions() {
  const out = [];
  for (const [subject, list] of Object.entries(EXTRA_QUESTIONS)) {
    out.push(...expandFlat(list, subject));
  }
  for (const [subject, list] of Object.entries(CATEGORY_EXTRAS)) {
    out.push(...expandFlat(list, subject));
  }
  for (const [subject, list] of Object.entries(JUDGE_QUESTIONS)) {
    for (const [grade, difficulty, statement, isTrue, explanation, category] of list) {
      out.push(buildJudgeQuestion(grade, subject, difficulty, statement, isTrue, explanation, category));
    }
  }
  return dedupeQuestions(out);
}

function dedupeQuestions(list) {
  const seen = new Set();
  return list.filter((q) => {
    const key = `${q.grade}|${q.subject}|${q.question}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function collectQuestions() {
  return dedupeQuestions([...collectBaseQuestions(), ...collectPackQuestions()]);
}

function seedUsers() {
  const insert = db.prepare(`
    INSERT INTO users (username, password_hash, display_name, avatar, grade, role, games_played, wins, best_score, total_score, correct_answers, total_answers)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const users = [
    ['admin', 'admin123', '管理员', '🦉', 6, 'admin', 0, 0, 0, 0, 0, 0],
    ['xiaoming', '123456', '小明', '🦊', 3, 'player', 18, 7, 610, 8240, 244, 310],
    ['xiaohua', '123456', '小华', '🐼', 4, 'player', 22, 6, 720, 10180, 290, 382],
    ['lingling', '123456', '玲玲', '🐰', 2, 'player', 15, 8, 560, 6120, 201, 250],
    ['haohao', '123456', '浩浩', '🐯', 5, 'player', 20, 5, 680, 9200, 268, 345],
    ['xiaoyu', '123456', '小雨', '🐧', 1, 'player', 12, 6, 480, 4030, 152, 198],
    ['kele', '123456', '可乐', '🐨', 6, 'player', 26, 9, 810, 13540, 331, 430],
    ['xiaoxue', '123456', '小雪', '🦄', 4, 'player', 9, 3, 520, 3280, 129, 165],
  ];
  let added = 0;
  for (const [username, password, displayName, avatar, grade, role, gp, wins, best, total, ca, ta] of users) {
    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (exists) continue;
    insert.run(username, hashPassword(password), displayName, avatar, grade, role, gp, wins, best, total, ca, ta);
    added++;
  }
  return added;
}

function seedQuestions() {
  const insert = db.prepare(`
    INSERT INTO questions (grade, subject, difficulty, question, options, answer, explanation, category, type)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const exists = db.prepare('SELECT 1 FROM questions WHERE grade = ? AND subject = ? AND question = ?');
  const insertAll = (list) => {
    let n = 0;
    for (const q of list) {
      if (exists.get(q.grade, q.subject, q.question)) continue;
      insert.run(
        q.grade,
        q.subject,
        q.difficulty,
        q.question,
        JSON.stringify(q.options),
        q.answer,
        q.explanation,
        q.category || '',
        q.type || 'choice'
      );
      n++;
    }
    return n;
  };
  let added = 0;
  db.exec('BEGIN');
  try {
    // 基础题库中的数学题由模板随机生成，只在空库时生成一次，避免每次启动新增题目
    if (db.prepare('SELECT COUNT(*) AS c FROM questions').get().c === 0) {
      added += insertAll(collectBaseQuestions());
    }
    // 教材题包是固定内容，始终补齐缺失题目
    added += insertAll(collectPackQuestions());
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  const total = db.prepare('SELECT COUNT(*) AS c FROM questions').get().c;
  return { added, total };
}

function migrateQuestionCategories() {
  const rows = db.prepare("SELECT id, subject, question, explanation, category FROM questions WHERE category = '' OR category IS NULL").all();
  if (!rows.length) return 0;
  const update = db.prepare("UPDATE questions SET category = ? WHERE id = ?");
  let updated = 0;
  db.exec('BEGIN');
  try {
    for (const row of rows) {
      update.run(classifyQuestion(row.subject, row.question, row.explanation), row.id);
      updated++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return updated;
}

function seedDatabase() {
  initSettings();
  const usersAdded = seedUsers();
  const q = seedQuestions();
  const questionsCategorized = migrateQuestionCategories();
  const eventsAdded = seedEvents();
  const mapsAdded = seedDefaultMaps();
  const mapsRelayout = require('../maps').migrateMapLayouts();
  const mapsLands = require('../maps').migrateMapLands();
  return {
    usersAdded,
    questionsAdded: q.added,
    questionsTotal: q.total,
    questionsCategorized,
    eventsAdded,
    mapsAdded,
    mapsRelayout,
    mapsLands,
  };
}

if (require.main === module) {
  const result = seedDatabase();
  console.log('Seed complete:', result);
  const stats = db.prepare(`
    SELECT grade, subject, COUNT(*) AS count FROM questions
    GROUP BY grade, subject ORDER BY grade, subject
  `).all();
  console.table(stats);
  console.table(
    db.prepare(`
      SELECT subject, category, type, COUNT(*) AS count FROM questions
      WHERE active = 1 GROUP BY subject, category, type ORDER BY subject, category, type
    `).all()
  );
  console.table(db.prepare('SELECT id, name, theme, size, active FROM maps ORDER BY id').all());
}

module.exports = { seedDatabase, collectQuestions };
