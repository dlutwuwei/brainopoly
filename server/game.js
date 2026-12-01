const crypto = require('crypto');
const { db } = require('./db');
const { BOARD, BONUS_TILES, PLAYER_COLORS, BOT_NAMES, CHARACTERS, GRADES, SUBJECTS } = require('./board');
const { categoryMeta } = require('./taxonomy');
const mapsLib = require('./maps');
const eventsLib = require('./events');

class GameError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const die = () => crypto.randomInt(1, 7);
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

function boardOf(state) {
  if (state && state.map && Array.isArray(state.map.tiles) && state.map.tiles.length) return state.map.tiles;
  return BOARD;
}

function tileAt(state, index) {
  return boardOf(state)[index] || null;
}

// 兼容早期把 ownership 存成玩家 key 字符串的存档
function ownerEntry(state, index) {
  const raw = state.ownership[index];
  if (!raw) return null;
  if (typeof raw === 'string') {
    const tile = tileAt(state, index);
    const entry = { owner: raw, level: 1, invested: tile ? tile.price : 0 };
    state.ownership[index] = entry;
    return entry;
  }
  // level 可以为 0（空地），只能用 isFinite 判断
  if (!Number.isFinite(raw.level)) raw.level = 1;
  if (!Number.isFinite(raw.invested)) {
    const tile = tileAt(state, index);
    raw.invested = tile ? tile.price : 0;
  }
  return raw;
}

function rentAt(tile, level, settings) {
  return mapsLib.rentFor(tile, level, settings);
}

// 地产格的土地信息（老存档的格子没有 landType 时按规则补齐）
function tileLand(state, tile) {
  return mapsLib.ensureTileLand(tile, (state && state.map && state.map.theme) || '');
}

// 当前等级的建筑名（0 = 空地）
function levelNameAt(state, tile, level) {
  const land = tileLand(state, tile);
  if (!level || level < 1) return { name: '空地', icon: '🌱' };
  const building = (land.buildings || [])[level - 1];
  return building || mapsLib.LEVELS[level - 1] || { name: `Lv.${level}`, icon: '🏠' };
}

function addLog(state, icon, text, player) {
  state.log.unshift({ icon, text, player: player || null, t: Date.now() });
  if (state.log.length > 40) state.log.length = 40;
}

function pickQuestion(grade, recent = [], settings, subject = null, category = null) {
  let all;
  if (subject && category) {
    // 选定学科+分类后，只在该分类内抽题；本年级不够时在同分类内换年级兜底
    all = db
      .prepare('SELECT * FROM questions WHERE grade = ? AND subject = ? AND category = ? AND active = 1')
      .all(grade, subject, category);
    if (!all.length) {
      all = db.prepare('SELECT * FROM questions WHERE subject = ? AND category = ? AND active = 1').all(subject, category);
    }
    if (!all.length) throw new GameError('该分类题库为空，请联系管理员导入题目');
  } else if (subject) {
    all = db.prepare('SELECT * FROM questions WHERE grade = ? AND subject = ? AND active = 1').all(grade, subject);
    // 选定学科后只在学科内兜底（先换年级，不能串到别的学科）
    if (!all.length) {
      all = db.prepare('SELECT * FROM questions WHERE subject = ? AND active = 1').all(subject);
    }
    if (!all.length) throw new GameError('该学科题库为空，请联系管理员导入题目');
  } else {
    all = db.prepare('SELECT * FROM questions WHERE grade = ? AND active = 1').all(grade);
  }
  if (!all.length) {
    const any = db.prepare('SELECT * FROM questions WHERE active = 1').all();
    if (!any.length) throw new GameError('题库为空，请联系管理员导入题目');
    return toQuestion(any[rnd(0, any.length - 1)], settings);
  }
  const recentSet = new Set(recent.slice(-24));
  let pool = all.filter((q) => !recentSet.has(q.id));
  if (!pool.length) pool = all;
  const weights = grade <= 2 ? [0.5, 0.35, 0.15] : grade <= 4 ? [0.4, 0.4, 0.2] : [0.3, 0.4, 0.3];
  const roll = Math.random();
  let difficulty = roll < weights[0] ? 1 : roll < weights[0] + weights[1] ? 2 : 3;
  let candidates = pool.filter((q) => q.difficulty === difficulty);
  if (!candidates.length) {
    for (const d of [1, 2, 3]) {
      candidates = pool.filter((q) => q.difficulty === d);
      if (candidates.length) break;
    }
  }
  if (!candidates.length) candidates = pool;
  const row = candidates[rnd(0, candidates.length - 1)];
  return toQuestion(row, settings);
}

function toQuestion(row, settings) {
  const rewardKey = row.difficulty === 1 ? 'rewardEasy' : row.difficulty === 2 ? 'rewardMedium' : 'rewardHard';
  return {
    id: row.id,
    grade: row.grade,
    subject: row.subject,
    category: row.category || null,
    type: row.type || 'choice',
    difficulty: row.difficulty,
    question: row.question,
    options: JSON.parse(row.options),
    answer: row.answer,
    explanation: row.explanation || '',
    points: Number(settings[rewardKey]) || 20,
  };
}

function defaultCharacterFor(user) {
  const byAvatar = CHARACTERS.find((c) => c.emoji === (user && user.avatar));
  return byAvatar || CHARACTERS[0];
}

function makePlayers(user, botCount, settings, characterId) {
  const chosen = CHARACTERS.find((c) => c.id === characterId) || defaultCharacterFor(user);
  const botChars = [...CHARACTERS].filter((c) => c.id !== chosen.id).sort(() => Math.random() - 0.5);
  const players = [
    {
      key: 'p0',
      name: user.display_name,
      avatar: chosen.emoji,
      character: chosen.id,
      color: PLAYER_COLORS[0],
      isBot: false,
      botSkill: 0,
      points: settings.startingPoints,
      pos: 0,
      streak: 0,
      doubleNext: false,
      shield: false,
      lands: [],
      correct: 0,
      answered: 0,
      bankrupt: false,
    },
  ];
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  for (let i = 0; i < botCount; i++) {
    const botChar = botChars[i % botChars.length];
    players.push({
      key: `p${i + 1}`,
      name: names[i % names.length],
      avatar: botChar.emoji,
      character: botChar.id,
      color: PLAYER_COLORS[i + 1],
      isBot: true,
      botSkill: clamp(Number(settings.botSkill) + (Math.random() - 0.5) * 0.08, 0.35, 0.9),
      points: settings.startingPoints,
      pos: 0,
      streak: 0,
      doubleNext: false,
      shield: false,
      lands: [],
      correct: 0,
      answered: 0,
      bankrupt: false,
    });
  }
  return players;
}

function createGame(user, options, settings) {
  const grade = parseInt(options.grade, 10);
  const mode = options.mode === 'free' ? 'free' : 'rounds';
  const botCount = clamp(parseInt(options.bots, 10) || settings.defaultBots, 1, 3);
  const rounds = mode === 'free' ? null : clamp(parseInt(options.rounds, 10) || settings.defaultRounds, 3, 20);
  if (!GRADES.includes(grade)) throw new GameError('请选择 1-6 年级');
  const subject = options.subject && options.subject !== 'all' ? String(options.subject) : null;
  if (subject && !SUBJECTS[subject]) throw new GameError('学科选择不正确');
  const category = options.category && options.category !== 'all' ? String(options.category) : null;
  if (category) {
    if (!subject) throw new GameError('请先选择学科，再选择题目分类');
    if (!categoryMeta(subject, category)) throw new GameError('题目分类选择不正确');
    const categoryCount = db
      .prepare('SELECT COUNT(*) c FROM questions WHERE subject = ? AND category = ? AND active = 1')
      .get(subject, category).c;
    if (!categoryCount) throw new GameError('该分类题库为空，请联系管理员导入题目');
  }
  if (subject) {
    const count = db.prepare('SELECT COUNT(*) c FROM questions WHERE subject = ? AND active = 1').get(subject).c;
    if (!count) throw new GameError('该学科题库为空，请联系管理员导入题目');
  }

  const mapId = parseInt(options.mapId, 10);
  let mapRow = mapId
    ? db.prepare('SELECT * FROM maps WHERE id = ?').get(mapId)
    : db.prepare('SELECT * FROM maps WHERE active = 1 ORDER BY size ASC, id ASC LIMIT 1').get();
  if (!mapRow) throw new GameError('地图库还没有可用的地图，请联系管理员生成');
  if (!mapRow.active) throw new GameError('这张地图已经停用，请重新选择');
  const mapInfo = mapsLib.getMapById(mapRow.id);
  const mapTiles = mapsLib.hasLayout(mapInfo.tiles) ? mapInfo.tiles : mapsLib.applyLayout(mapInfo.tiles);
  const boardTiles = mapsLib.expandBoardWithGaps(mapsLib.ensureTilesLands(mapTiles, mapInfo.theme));
  const mapSnapshot = {
    id: mapInfo.id,
    name: mapInfo.name,
    theme: mapInfo.theme,
    themeName: mapInfo.themeName,
    themeIcon: mapInfo.themeIcon,
    themeColor: mapInfo.themeColor,
    size: boardTiles.length,
    tiles: boardTiles,
  };

  db.prepare("UPDATE games SET status = 'abandoned' WHERE user_id = ? AND status = 'playing'").run(user.id);

  const players = makePlayers(user, botCount, settings, options.character);
  const state = {
    grade,
    subject,
    category,
    mode,
    totalRounds: rounds,
    map: mapSnapshot,
    players,
    current: 0,
    round: 1,
    phase: 'awaiting_answer',
    question: null,
    lastDice: null,
    lastAnswer: null,
    lastEvent: null,
    lastEventId: null,
    pending: null,
    ownership: {},
    recentQuestions: [],
    log: [],
    startedAt: new Date().toISOString(),
    summary: null,
    rank: 0,
    finalScore: 0,
  };
  addLog(
    state,
    '🎈',
    mode === 'free'
      ? `新的知识冒险开始啦！地图「${mapSnapshot.name}」共 ${mapSnapshot.size} 格（含路边空地），自由模式：让对手全部破产就能获胜！`
      : `新的知识冒险开始啦！地图「${mapSnapshot.name}」共 ${mapSnapshot.size} 格（含路边空地），${rounds} 轮后按总资产排名。`
  );
  startTurn(state, settings);
  const info = db
    .prepare(`
      INSERT INTO games (user_id, grade, rounds, status, state, map_id, map_name, map_theme, map_size)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(user.id, grade, rounds || 0, 'playing', JSON.stringify(state), mapSnapshot.id, mapSnapshot.name, mapSnapshot.theme, mapSnapshot.size);
  const gameId = Number(info.lastInsertRowid);
  return { gameId, state };
}

function startTurn(state, settings) {
  if (state.phase === 'finished') return;
  const player = state.players[state.current];
  if (!player) return;
  if (player.bankrupt) {
    endTurn(state, settings);
    return;
  }
  state.phase = 'awaiting_answer';
  state.pending = null;
  state.lastAnswer = null;
  state.lastDice = null;
  state.question = pickQuestion(state.grade, state.recentQuestions, settings, state.subject, state.category);
  if (state.question) {
    state.recentQuestions.push(state.question.id);
    if (state.recentQuestions.length > 40) state.recentQuestions.shift();
  }
  addLog(state, '❓', `轮到 ${player.name} 答题，答对才能掷骰子。`, player.key);
}

function activePlayerCount(state) {
  return state.players.filter((p) => !p.bankrupt).length;
}

function endTurn(state, settings) {
  if (state.phase === 'finished') return;
  const total = state.players.length;
  let next = state.current;
  let wrapped = false;
  let found = false;
  for (let i = 0; i < total; i++) {
    next += 1;
    if (next >= total) {
      next = 0;
      wrapped = true;
    }
    if (!state.players[next].bankrupt) {
      found = true;
      break;
    }
  }
  if (!found) {
    finishGame(state);
    return;
  }
  if (wrapped) {
    state.round += 1;
    if (state.mode !== 'free' && state.round > state.totalRounds) {
      finishGame(state);
      return;
    }
  }
  if (state.mode === 'free' && activePlayerCount(state) <= 1) {
    finishGame(state);
    return;
  }
  state.current = next;
  startTurn(state, settings);
}

function finishGame(state) {
  if (state.phase === 'finished') return;
  state.phase = 'finished';
  state.pending = null;
  state.question = null;
  const board = boardOf(state);
  const ranked = state.players
    .map((p) => {
      const lands = (p.lands || [])
        .map((idx) => {
          const tile = board[idx];
          if (!tile) return null;
          const land = tileLand(state, tile);
          const entry = ownerEntry(state, idx);
          const level = entry ? Number.isFinite(entry.level) ? entry.level : 1 : 0;
          const info = levelNameAt(state, land, level);
          const landInfo = mapsLib.LAND_TYPES[land.landType] || mapsLib.LAND_TYPES.residential;
          const value = entry && Number.isFinite(entry.invested) ? entry.invested : land.price;
          return {
            index: idx,
            name: tile.name,
            icon: tile.icon,
            subject: tile.subject || null,
            price: land.price,
            level,
            levelName: info.name,
            levelIcon: info.icon || null,
            landType: land.landType,
            landName: landInfo.name,
            value,
          };
        })
        .filter(Boolean);
      const landValue = lands.reduce((sum, l) => sum + l.value, 0);
      return {
        key: p.key,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        isBot: p.isBot,
        points: p.points,
        lands,
        landValue,
        bankrupt: !!p.bankrupt,
        total: p.bankrupt ? 0 : p.points + landValue,
        correct: p.correct,
        answered: p.answered,
        streak: p.streak,
      };
    })
    .sort(
      (a, b) =>
        (a.bankrupt === b.bankrupt ? 0 : a.bankrupt ? 1 : -1) ||
        b.total - a.total ||
        b.points - a.points ||
        b.correct - a.correct
    );
  ranked.forEach((p, i) => {
    p.rank = i + 1;
  });
  const human = ranked.find((p) => p.key === 'p0');
  state.summary = {
    players: ranked,
    winnerKey: ranked[0].key,
    mode: state.mode || 'rounds',
    subject: state.subject || null,
    category: state.category || null,
    finishedAt: new Date().toISOString(),
    rounds: state.mode === 'free' ? state.round : state.totalRounds,
    mapName: state.map ? state.map.name : '知识地图',
    mapSize: state.map ? state.map.size : BOARD.length,
  };
  state.rank = human ? human.rank : 0;
  state.finalScore = human ? human.total : 0;
  for (const p of state.players) {
    const s = ranked.find((r) => r.key === p.key);
    p.totalAssets = s ? s.total : p.points;
    p.rank = s ? s.rank : 0;
  }
  addLog(
    state,
    '🏁',
    state.mode === 'free'
      ? `游戏结束！${ranked[0].name} 坚持到了最后，成为自由模式的大赢家！`
      : `游戏结束！${ranked[0].name} 获得第一名，总资产 ${ranked[0].total} 分。`
  );
}

function movePlayer(state, settings, steps) {
  const player = state.players[state.current];
  const board = boardOf(state);
  const from = player.pos;
  let passedStart = false;
  let startBonus = 0;
  for (let i = 0; i < steps; i++) {
    player.pos = (player.pos + 1) % board.length;
    if (player.pos === 0) {
      passedStart = true;
      startBonus = Number(settings.startBonus) || 20;
      player.points += startBonus;
      addLog(state, '🚩', `${player.name} 经过起点，获得 ${startBonus} 积分。`, player.key);
    }
  }
  return { from, to: player.pos, passedStart, startBonus };
}

function rentFor(tile, level, settings) {
  return rentAt(tile, level, settings);
}

function bankruptPlayer(state, player, creditor) {
  const remaining = Math.max(0, player.points);
  player.points = 0;
  if (creditor) creditor.points += remaining;
  const lands = Array.isArray(player.lands) ? [...player.lands] : [];
  for (const index of lands) {
    const entry = ownerEntry(state, index);
    if (!entry || entry.owner !== player.key) continue;
    if (creditor) {
      state.ownership[index] = {
        owner: creditor.key,
        level: entry.level || 1,
        invested: entry.invested || 0,
      };
      if (!Array.isArray(creditor.lands)) creditor.lands = [];
      if (!creditor.lands.includes(index)) creditor.lands.push(index);
    } else {
      delete state.ownership[index];
    }
  }
  player.lands = [];
  player.bankrupt = true;
  player.bankruptAt = new Date().toISOString();
  player.streak = 0;
  player.doubleNext = false;
  player.shield = false;
  addLog(
    state,
    '💥',
    `${player.name} 的积分不足以支付租金，宣告破产！${creditor ? `名下地产全部归 ${creditor.name} 所有。` : ''}`,
    player.key
  );
}

function resolveLanding(state, settings, { isBot = false, timeline = [] } = {}) {
  const player = state.players[state.current];
  const board = boardOf(state);
  const tile = board[player.pos];
  if (!tile) return { type: 'none', endTurn: true };

  if (tile.type === 'gap') {
    if (isBot) timeline.push({ kind: 'gap' });
    addLog(state, '🟩', `${player.name} 停在路边空地，这里不能购买，稍作休息。`, player.key);
    return { type: 'gap', endTurn: true, notice: '路边空地不能购买，稍作休息继续前进～' };
  }

  if (tile.type === 'property') {
    const land = tileLand(state, tile);
    const landInfo = mapsLib.LAND_TYPES[land.landType] || mapsLib.LAND_TYPES.residential;
    const levels = mapsLib.landLevels(land, settings);
    const entry = ownerEntry(state, player.pos);
    if (!entry) {
      if (isBot) {
        const canBuy = player.points >= land.price + 10;
        const wantsBuy = canBuy && Math.random() < 0.88;
        if (wantsBuy) {
          player.points -= land.price;
          state.ownership[player.pos] = { owner: player.key, level: 0, invested: land.price };
          player.lands.push(player.pos);
          addLog(state, '🟫', `${player.name} 用 ${land.price} 积分买下了这块${landInfo.name}。`, player.key);
          timeline.push({ kind: 'buy', tileName: tile.name, price: land.price, landName: landInfo.name, accepted: true });
          return { type: 'buy', endTurn: true, notice: `${player.name} 买下了这块${landInfo.name}！` };
        }
        addLog(state, '👀', `${player.name} 看了看这块${landInfo.name}，暂时没有买。`, player.key);
        timeline.push({ kind: 'buy', tileName: tile.name, price: land.price, landName: landInfo.name, accepted: false });
        return { type: 'buy', endTurn: true, notice: `${player.name} 没有买地。` };
      }
      if (player.points >= land.price) {
        state.phase = 'awaiting_buy';
        state.pending = {
          type: 'buy',
          tileIndex: player.pos,
          tileName: tile.name,
          tileIcon: tile.icon,
          price: land.price,
          subject: tile.subject,
          landType: land.landType,
          landName: landInfo.name,
          landIcon: landInfo.icon,
          landDesc: landInfo.desc,
          landColor: landInfo.color,
          levels,
          rents: levels,
          buildings: land.buildings,
        };
        return { type: 'buy', endTurn: false };
      }
      addLog(state, '💸', `${player.name} 想买这块${landInfo.name}，但要 ${land.price} 积分，先继续努力吧。`, player.key);
      return {
        type: 'buy',
        endTurn: true,
        notice: `这块${landInfo.name}需要 ${land.price} 积分，你的积分还不够哦。`,
      };
    }
    const level = Number.isFinite(entry.level) ? entry.level : 1;
    if (entry.owner === player.key) {
      if (level < mapsLib.MAX_LEVEL) {
        const nextLevel = level + 1;
        const cost = mapsLib.buildCost(land, nextLevel);
        const nextInfo = levelNameAt(state, land, nextLevel);
        const isBuild = level === 0;
        if (isBot) {
          const eager = isBuild ? 0.85 : 0.38 + clamp(player.botSkill || 0.7, 0.3, 0.95) * 0.4;
          const wantsBuild = player.points >= cost + 15 && Math.random() < eager;
          if (wantsBuild) {
            player.points -= cost;
            entry.level = nextLevel;
            entry.invested += cost;
            addLog(
              state,
              '🏗️',
              isBuild
                ? `${player.name} 花 ${cost} 积分在这块${landInfo.name}上盖起了${nextInfo.name}，租金 ${levels[nextLevel].rent}。`
                : `${player.name} 花 ${cost} 积分把这块${landInfo.name}上的建筑升级为${nextInfo.name}，租金涨到 ${levels[nextLevel].rent}。`,
              player.key
            );
            timeline.push({
              kind: 'upgrade',
              tileName: tile.name,
              landName: landInfo.name,
              isBuild,
              level: nextLevel,
              levelName: nextInfo.name,
              cost,
              rent: levels[nextLevel].rent,
            });
            return { type: 'upgrade', endTurn: true, notice: `${player.name} 在这块${landInfo.name}上${isBuild ? '盖起了' : '升级了'}${nextInfo.name}。` };
          }
          addLog(state, '😊', `${player.name} 回到了自己的「${tile.name}」，暂时没有${isBuild ? '盖房' : '升级'}。`, player.key);
          return {
            type: 'self',
            endTurn: true,
            notice: isBuild ? '空地先留着，下次再来盖房。' : `回到自己的「${tile.name}」，不用付租金。`,
          };
        }
        if (player.points >= cost) {
          state.phase = 'awaiting_upgrade';
          state.pending = {
            type: 'upgrade',
            tileIndex: player.pos,
            tileName: tile.name,
            tileIcon: tile.icon,
            subject: tile.subject,
            landType: land.landType,
            landName: landInfo.name,
            landIcon: landInfo.icon,
            landDesc: landInfo.desc,
            landColor: landInfo.color,
            currentLevel: level,
            nextLevel,
            nextLevelName: nextInfo.name,
            nextLevelIcon: nextInfo.icon,
            isBuild,
            cost,
            levels,
            rents: levels,
            buildings: land.buildings,
          };
          return { type: 'upgrade', endTurn: false };
        }
        addLog(
          state,
          '😊',
          `${player.name} 回到了自己的「${tile.name}」，${isBuild ? '盖房' : '升级'}需要 ${cost} 积分，这次先攒着。`,
          player.key
        );
        return {
          type: 'self',
          endTurn: true,
          notice: `回到自己的「${tile.name}」，${isBuild ? '盖房' : '升级'}需要 ${cost} 积分，积分还不够哦。`,
        };
      }
      addLog(state, '😊', `${player.name} 回到了自己的「${tile.name}」，它已经是最高等级啦。`, player.key);
      return { type: 'self', endTurn: true, notice: `「${tile.name}」已经盖到顶啦，不用再升级。` };
    }
    const owner = state.players.find((p) => p.key === entry.owner);
    if (!owner) return { type: 'none', endTurn: true };
    const ownerLevel = Number.isFinite(entry.level) ? entry.level : 1;
    const rent = rentFor(land, ownerLevel, settings);
    if (player.shield) {
      player.shield = false;
      addLog(state, '🛡️', `${player.name} 使用免租护盾，抵消了这块${landInfo.name}的租金。`, player.key);
      timeline.push({ kind: 'shield', tileName: tile.name });
      return { type: 'rent', endTurn: true, notice: '免租护盾生效，这次不用付租金！' };
    }
    const levelInfo = levelNameAt(state, land, ownerLevel);
    if (state.mode === 'free' && player.points < rent) {
      const paid = Math.max(0, player.points);
      player.points -= paid;
      owner.points += paid;
      addLog(
        state,
        '💰',
        `${player.name} 向 ${owner.name} 支付「${tile.name}」租金 ${paid} 积分，仍无力承担全额 ${rent} 积分。`,
        player.key
      );
      timeline.push({ kind: 'rent', tileName: tile.name, amount: paid, owner: owner.name, level: ownerLevel });
      bankruptPlayer(state, player, owner);
      timeline.push({
        kind: 'bankrupt',
        playerName: player.name,
        playerKey: player.key,
        creditor: owner.name,
      });
      if (player.key === 'p0' || activePlayerCount(state) <= 1) {
        finishGame(state);
        return {
          type: 'rent',
          endTurn: false,
          gameOver: true,
          notice: `${player.name} 破产了，游戏结束。`,
        };
      }
      return {
        type: 'rent',
        endTurn: true,
        notice: `${player.name} 无力支付租金，破产出局！`,
      };
    }
    const paid = Math.min(player.points, rent);
    player.points -= paid;
    owner.points += paid;
    addLog(
      state,
      '💰',
      `${player.name} 向 ${owner.name} 支付「${tile.name}」租金 ${paid} 积分。`,
      player.key
    );
    timeline.push({ kind: 'rent', tileName: tile.name, amount: paid, owner: owner.name, level: ownerLevel });
    return {
      type: 'rent',
      endTurn: true,
      notice: `踩到 ${owner.name} 的${tile.name}，支付租金 ${paid} 积分。`,
    };
  }

  if (tile.type === 'event') {
    if (!settings.enableEvents) {
      addLog(state, '🍀', '今天的随机事件休息了。', player.key);
      return { type: 'event', endTurn: true, notice: '随机事件暂时关闭。' };
    }
    const event = drawEvent(state, player, timeline);
    if (isBot) {
      return {
        type: 'event',
        endTurn: true,
        notice: `${event.title}：${event.text}${event.points ? `（+${event.points} 积分）` : ''}`,
      };
    }
    state.phase = 'event';
    state.pending = { type: 'event', event, tileIndex: player.pos };
    return { type: 'event', endTurn: false, notice: `${event.title}：${event.text}` };
  }

  if (tile.type === 'bonus') {
    const legacy = !state.map ? BONUS_TILES[player.pos] : null;
    const bonus = legacy || { points: 30, text: `在「${tile.name}」获得 30 积分！` };
    player.points += bonus.points;
    addLog(state, '🎁', `${player.name} 在「${tile.name}」获得 ${bonus.points} 积分。`, player.key);
    timeline.push({ kind: 'bonus', tileName: tile.name, points: bonus.points });
    if (isBot) {
      return { type: 'bonus', endTurn: true, notice: `${player.name} 获得 ${bonus.points} 积分。` };
    }
    state.phase = 'bonus';
    state.pending = {
      type: 'bonus',
      tileIndex: player.pos,
      tileName: tile.name,
      tileIcon: tile.icon,
      points: bonus.points,
      text: bonus.text,
    };
    return { type: 'bonus', endTurn: false };
  }

  // start
  addLog(state, '🚩', `${player.name} 停在起点，稍作休息。`, player.key);
  return { type: 'start', endTurn: true, notice: '停在起点，准备下一轮出发！' };
}

function drawEvent(state, player, timeline) {
  const theme = (state.map && state.map.theme) || '';
  const row = eventsLib.pickPositiveEvent(theme, state.lastEventId);
  const points = row ? Math.max(0, Number(row.points) || 0) : 0;
  const event = row
    ? { id: row.id, type: 'positive', icon: row.icon || '✨', title: row.title, text: row.text, points, effect: {} }
    : {
        id: 0,
        type: 'positive',
        icon: '✨',
        title: '神秘事件',
        text: '今天没有找到可用的事件，继续冒险吧！',
        points: 0,
        effect: {},
      };
  player.points += points;
  if (row) state.lastEventId = row.id;
  state.lastEvent = {
    id: event.id,
    type: event.type,
    icon: event.icon,
    title: event.title,
    text: event.text,
    points: event.points,
  };
  addLog(
    state,
    event.icon,
    `${player.name} 触发事件「${event.title}」：${event.text}${points ? `，获得 ${points} 积分` : ''}。`,
    player.key
  );
  timeline.push({ kind: 'event', icon: event.icon, title: event.title, text: event.text, points: event.points });
  return event;
}

function maybeAccident(state, settings, player, timeline = []) {
  if (!settings.enableEvents || !player || player.bankrupt) return null;
  const raw = Number(settings.eventRiskRate);
  const chance = Number.isFinite(raw) ? clamp(raw, 0, 1) : 0.1;
  if (!chance || Math.random() >= chance) return null;
  const row = eventsLib.pickNegativeEvent((state.map && state.map.theme) || '');
  if (!row) return null;
  const cost = Math.abs(Number(row.points) || 0);
  const paid = Math.min(Math.max(0, player.points), cost);
  player.points -= paid;
  const event = {
    id: row.id,
    type: 'negative',
    icon: row.icon || '⚡',
    title: row.title,
    text: row.text,
    points: -paid,
  };
  addLog(
    state,
    event.icon,
    `${player.name} 遇到意外「${event.title}」：${event.text}${paid ? `，扣除 ${paid} 积分。` : '，但没有积分可以扣除了。'}`,
    player.key
  );
  timeline.push({ kind: 'accident', icon: event.icon, title: event.title, text: event.text, points: event.points });
  return event;
}

function applyAnswer(state, gameId, player, question, choice, correct, settings, userId = null) {
  player.answered += 1;
  let points = 0;
  let basePoints = 0;
  let doubled = false;
  let streakBonus = 0;
  if (correct) {
    player.correct += 1;
    player.streak = (player.streak || 0) + 1;
    basePoints = question.points;
    if (player.doubleNext) {
      basePoints *= 2;
      doubled = true;
      player.doubleNext = false;
    }
    points = basePoints;
    if (settings.streakEnabled && player.streak % Math.max(2, Number(settings.streakLength) || 3) === 0) {
      streakBonus = Number(settings.streakBonus) || 0;
      points += streakBonus;
    }
    player.points += points;
    addLog(state, '✅', `${player.name} 答对了，获得 ${points} 积分${doubled ? '（双倍）' : ''}${streakBonus ? `，连对奖励 ${streakBonus}` : ''}。`, player.key);
  } else {
    player.streak = 0;
    addLog(state, '💡', `${player.name} 答错了，本轮停留。正确答案是「${question.options[question.answer]}」。`, player.key);
  }
  db.prepare(`
    INSERT INTO answers (game_id, player_key, user_id, question_id, subject, difficulty, correct, points)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(gameId, player.key, player.isBot ? null : userId, question.id, question.subject, question.difficulty, correct ? 1 : 0, points);
  state.lastAnswer = {
    correct,
    choice,
    answerIndex: question.answer,
    explanation: question.explanation,
    points,
    basePoints,
    doubled,
    streakBonus,
  };
  return { points, basePoints, doubled, streakBonus };
}

function answerQuestion(game, state, choice, settings) {
  if (state.phase !== 'awaiting_answer') throw new GameError('现在不是答题阶段');
  const player = state.players[state.current];
  if (player.isBot) throw new GameError('机器人正在答题，请稍候');
  const q = state.question;
  if (!q) throw new GameError('题目加载失败，请刷新');
  const correct = Number(choice) === q.answer;
  const res = applyAnswer(state, game.id, player, q, Number(choice), correct, settings, game.user_id);
  if (correct) {
    state.phase = 'ready_to_roll';
  } else {
    endTurn(state, settings);
  }
  return { correct, answerIndex: q.answer, explanation: q.explanation, ...res };
}

function rollForPlayer(game, state, settings) {
  if (state.phase !== 'ready_to_roll') throw new GameError('请先答对题目才能掷骰子');
  const player = state.players[state.current];
  if (player.isBot) throw new GameError('机器人正在掷骰子，请稍候');
  state.question = null;
  state.lastAnswer = null;
  const value = die();
  const from = player.pos;
  const mv = movePlayer(state, settings, value);
  state.lastDice = { value, from, to: player.pos };
  const accident = maybeAccident(state, settings, player);
  const result = resolveLanding(state, settings);
  if (result.endTurn) endTurn(state, settings);
  const tile = tileAt(state, player.pos);
  return {
    dice: value,
    from,
    to: player.pos,
    passedStart: mv.passedStart,
    startBonus: mv.startBonus,
    accident,
    landing: tile ? { type: result.type, tileIndex: tile.i, tileName: tile.name } : null,
    pending: state.pending,
    notice: result.notice || null,
  };
}

function buyOrPass(game, state, buy, settings) {
  if (state.phase !== 'awaiting_buy') throw new GameError('当前没有可购买的地产');
  const player = state.players[state.current];
  const pending = state.pending;
  if (!pending || pending.type !== 'buy') throw new GameError('购买信息已失效');
  let bought = false;
  let notice = '';
  if (buy) {
    if (player.points < pending.price) throw new GameError('积分不足，无法购买');
    player.points -= pending.price;
    state.ownership[pending.tileIndex] = { owner: player.key, level: 0, invested: pending.price };
    player.lands.push(pending.tileIndex);
    bought = true;
    addLog(
      state,
      '🟫',
      `${player.name} 用 ${pending.price} 积分买下了这块${pending.landName || ''}。`,
      player.key
    );
    notice = `成功买下这块${pending.landName || ''}！踩到这块空地时就能盖房啦。`;
  } else {
    addLog(state, '👋', `${player.name} 暂时放弃购买这块${pending.landName || ''}。`, player.key);
    notice = `你选择暂时不买这块${pending.landName || ''}。`;
  }
  state.pending = null;
  endTurn(state, settings);
  return { bought, price: pending.price, tileName: pending.tileName, landName: pending.landName || null, notice };
}

function upgradeOrPass(game, state, doUpgrade, settings) {
  if (state.phase !== 'awaiting_upgrade') throw new GameError('当前没有可升级的地产');
  const player = state.players[state.current];
  const pending = state.pending;
  if (!pending || pending.type !== 'upgrade') throw new GameError('升级信息已失效');
  const entry = ownerEntry(state, pending.tileIndex);
  if (!entry || entry.owner !== player.key) throw new GameError('这块地产已经不属于你了');
  let upgraded = false;
  let notice = '';
  if (doUpgrade) {
    if (player.points < pending.cost) throw new GameError('积分不足，无法升级');
    if (entry.level !== pending.currentLevel) throw new GameError('地产等级已经变化，请刷新页面');
    player.points -= pending.cost;
    entry.level = pending.nextLevel;
    entry.invested += pending.cost;
    upgraded = true;
    const actionText = pending.isBuild ? '盖起了' : '升级为';
    addLog(
      state,
      '🏗️',
      `${player.name} 花 ${pending.cost} 积分在这块${pending.landName || ''}上${actionText}${pending.nextLevelName}。`,
      player.key
    );
    const rentAfter = (pending.rents || [])[pending.nextLevel];
    notice = `这块${pending.landName || ''}${actionText}${pending.nextLevelName}${rentAfter ? `，租金提高到 ${rentAfter.rent} 积分` : ''}！`;
  } else {
    addLog(state, '🏗️', `${player.name} 暂时没有动这块${pending.landName || ''}。`, player.key);
    notice = `你暂时没有${pending.isBuild ? '盖房' : '升级'}这块${pending.landName || ''}。`;
  }
  state.pending = null;
  endTurn(state, settings);
  const levelNow = entry.level;
  const infoNow = levelNameAt(state, boardOf(state)[pending.tileIndex], levelNow);
  return {
    upgraded,
    isBuild: !!pending.isBuild,
    cost: pending.cost,
    level: levelNow,
    levelName: infoNow.name,
    tileName: pending.tileName,
    landName: pending.landName || null,
    rent: (pending.rents || [])[levelNow] ? pending.rents[levelNow].rent : null,
    notice,
  };
}

function acknowledge(game, state, settings) {
  if (state.phase === 'event') {
    const event = state.pending && state.pending.event;
    state.pending = null;
    if (!event) throw new GameError('事件信息已失效');
    if (event.effect.freeRoll) {
      state.phase = 'ready_to_roll';
      state.question = null;
      addLog(state, '🎲', `${state.players[state.current].name} 获得免费掷骰机会！`, state.players[state.current].key);
      return { freeRoll: true, event, notice: '手气爆棚！不用答题，直接掷骰子吧。' };
    }
    endTurn(state, settings);
    return { freeRoll: false, event, notice: event.text };
  }
  if (state.phase === 'bonus') {
    const pending = state.pending;
    state.pending = null;
    endTurn(state, settings);
    return { freeRoll: false, event: null, notice: pending ? pending.text : '休息一下，继续出发！' };
  }
  if (state.phase === 'finished') return { freeRoll: false, event: null, notice: '游戏已经结束' };
  throw new GameError('现在没有需要确认的事件');
}

function runBotTurn(game, state, settings) {
  if (state.phase === 'finished') return [];
  const timeline = [];
  let guard = 0;
  while (guard++ < 5) {
    const player = state.players[state.current];
    if (!player) break;
    if (player.bankrupt) {
      endTurn(state, settings);
      break;
    }
    if (!player.isBot) break;

    if (state.phase === 'awaiting_answer') {
      const q = state.question;
      if (!q) {
        startTurn(state, settings);
        continue;
      }
      const delta = q.difficulty === 1 ? 0.12 : q.difficulty === 2 ? 0 : -0.15;
      const skill = clamp(player.botSkill + delta, 0.3, 0.94);
      const correct = Math.random() < skill;
      let choice = q.answer;
      if (!correct) {
        do {
          choice = rnd(0, q.options.length - 1);
        } while (choice === q.answer);
      }
      const res = applyAnswer(state, game.id, player, q, choice, correct, settings);
      timeline.push({
        kind: 'answer',
        correct,
        choice,
        answerIndex: q.answer,
        explanation: q.explanation,
        points: res.points,
        basePoints: res.basePoints,
        doubled: res.doubled,
        streakBonus: res.streakBonus,
        subject: q.subject,
        difficulty: q.difficulty,
        text: q.question,
        player: player.name,
        playerKey: player.key,
        playerIndex: state.current,
      });
      if (!correct) {
        endTurn(state, settings);
        break;
      }
      state.phase = 'ready_to_roll';
      continue;
    }

    if (state.phase === 'ready_to_roll') {
      const from = player.pos;
      const value = die();
      const mv = movePlayer(state, settings, value);
      state.lastDice = { value, from, to: player.pos };
      state.question = null;
      state.lastAnswer = null;
      timeline.push({ kind: 'dice', value, from, to: player.pos, player: player.name, playerKey: player.key, playerIndex: state.current });
      timeline.push({ kind: 'move', from, to: player.pos, passedStart: mv.passedStart, startBonus: mv.startBonus, playerKey: player.key, playerIndex: state.current });
      const markStart = timeline.length;
      maybeAccident(state, settings, player, timeline);
      const result = resolveLanding(state, settings, { isBot: true, timeline });
      for (let i = markStart; i < timeline.length; i++) {
        timeline[i].playerKey = player.key;
        timeline[i].playerIndex = state.current;
      }
      if (result.endTurn) {
        endTurn(state, settings);
        break;
      }
      if (result.freeRoll) {
        state.phase = 'ready_to_roll';
        state.question = null;
        timeline.push({ kind: 'freeRoll', playerKey: player.key, playerIndex: state.current });
        continue;
      }
      break;
    }

    if (state.phase === 'awaiting_buy') {
      // 理论上不会到这里，兜底自动放弃
      state.pending = null;
      endTurn(state, settings);
      break;
    }
    if (state.phase === 'event' || state.phase === 'bonus') {
      state.pending = null;
      endTurn(state, settings);
      break;
    }
    break;
  }
  if (state.phase !== 'finished' && state.phase === 'ready_to_roll' && state.players[state.current].isBot) {
    endTurn(state, settings);
  }
  return timeline;
}

function sanitizeState(state) {
  const s = JSON.parse(JSON.stringify(state));
  delete s.recentQuestions;
  delete s.lastEventId;
  if (s.map && Array.isArray(s.map.tiles)) {
    s.map.tiles = mapsLib.ensureTilesLands(s.map.tiles, s.map.theme);
  }
  if (s.question) {
    delete s.question.answer;
    delete s.question.explanation;
  }
  return s;
}

function getGameForClient(row) {
  const state = JSON.parse(row.state);
  const map = state.map || null;
  return {
    game: {
      id: row.id,
      grade: row.grade,
      mode: state.mode || (row.rounds === 0 ? 'free' : 'rounds'),
      subject: state.subject || null,
      category: state.category || null,
      rounds: state.mode === 'free' ? null : row.rounds,
      status: row.status,
      createdAt: row.created_at,
      finishedAt: row.finished_at,
      mapId: row.map_id || (map ? map.id : null),
      mapName: row.map_name || (map ? map.name : '知识地图'),
      mapTheme: row.map_theme || (map ? map.theme : null),
      mapSize: row.map_size || (map ? map.size : BOARD.length),
    },
    state: sanitizeState(state),
  };
}

function loadOwnedGame(userId, gameId) {
  const row = db.prepare('SELECT * FROM games WHERE id = ? AND user_id = ?').get(gameId, userId);
  if (!row) throw new GameError('找不到这局游戏', 404);
  return row;
}

function saveGame(gameRow, state) {
  const json = JSON.stringify(state);
  if (state.phase === 'finished') {
    if (gameRow.status === 'finished') {
      db.prepare('UPDATE games SET state = ? WHERE id = ?').run(json, gameRow.id);
      return;
    }
    const summary = state.summary || { players: [] };
    db.prepare(`
      UPDATE games SET status = 'finished', state = ?, summary = ?, final_score = ?, rank = ?,
        finished_at = datetime('now','localtime') WHERE id = ?
    `).run(json, JSON.stringify(summary), state.finalScore || 0, state.rank || 0, gameRow.id);
    const human = state.players.find((p) => !p.isBot) || state.players[0];
    if (human) {
      db.prepare(`
        UPDATE users SET games_played = games_played + 1,
          wins = wins + ?, best_score = MAX(best_score, ?), total_score = total_score + ?,
          correct_answers = correct_answers + ?, total_answers = total_answers + ?
        WHERE id = ?
      `).run(
        state.rank === 1 ? 1 : 0,
        state.finalScore || 0,
        state.finalScore || 0,
        human.correct || 0,
        human.answered || 0,
        gameRow.user_id
      );
    }
    gameRow.status = 'finished';
  } else {
    db.prepare('UPDATE games SET state = ? WHERE id = ?').run(json, gameRow.id);
  }
}

function abandonGame(userId, gameId) {
  db.prepare("UPDATE games SET status = 'abandoned' WHERE id = ? AND user_id = ? AND status = 'playing'").run(gameId, userId);
}

function getActiveGame(userId) {
  return db
    .prepare("SELECT * FROM games WHERE user_id = ? AND status = 'playing' ORDER BY id DESC LIMIT 1")
    .get(userId);
}

function getActiveGameList(userId) {
  return db
    .prepare("SELECT id, grade, rounds, map_id, map_name, map_size, created_at FROM games WHERE user_id = ? AND status = 'playing' ORDER BY id DESC")
    .all(userId);
}

function getHistory(userId, limit = 20) {
  const rows = db
    .prepare('SELECT * FROM games WHERE user_id = ? AND status = ? ORDER BY id DESC LIMIT ?')
    .all(userId, 'finished', limit);
  return rows.map((row) => {
    let summary = null;
    try {
      summary = row.summary ? JSON.parse(row.summary) : null;
    } catch {}
    return {
      id: row.id,
      grade: row.grade,
      mode: (summary && summary.mode) || (row.rounds === 0 ? 'free' : 'rounds'),
      subject: (summary && summary.subject) || null,
      category: (summary && summary.category) || null,
      rounds: row.rounds,
      mapName: row.map_name || (summary && summary.mapName) || '知识地图',
      mapSize: row.map_size || (summary && summary.mapSize) || null,
      finalScore: row.final_score,
      rank: row.rank,
      finishedAt: row.finished_at,
      summary,
    };
  });
}

function getGameSummary(userId, gameId) {
  const row = db.prepare('SELECT * FROM games WHERE id = ? AND user_id = ?').get(gameId, userId);
  if (!row) throw new GameError('找不到这局游戏', 404);
  let summary = null;
  try {
    summary = row.summary ? JSON.parse(row.summary) : null;
  } catch {}
  return {
    id: row.id,
    grade: row.grade,
    mode: (summary && summary.mode) || (row.rounds === 0 ? 'free' : 'rounds'),
    subject: (summary && summary.subject) || null,
    category: (summary && summary.category) || null,
    rounds: row.rounds,
    mapName: row.map_name || (summary && summary.mapName) || '知识地图',
    mapSize: row.map_size || (summary && summary.mapSize) || null,
    finalScore: row.final_score,
    rank: row.rank,
    finishedAt: row.finished_at,
    createdAt: row.created_at,
    summary,
  };
}

module.exports = {
  GameError,
  createGame,
  getGameForClient,
  loadOwnedGame,
  saveGame,
  abandonGame,
  getActiveGame,
  getActiveGameList,
  getHistory,
  getGameSummary,
  sanitizeState,
  answerQuestion,
  rollForPlayer,
  buyOrPass,
  upgradeOrPass,
  acknowledge,
  runBotTurn,
};
