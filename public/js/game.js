import { api, escapeHtml, gradeLabel, difficultyLabel } from './api.js';
import { store } from './store.js';
import { toast, toastHtml, openModal, closeModal, confirmDialog, confetti } from './ui.js';
import { sfx } from './sfx.js';
import { createBoardScene } from './scene3d.js';

let hostEl = null;
let scene = null;
let gameInfo = null;
let state = null;
let busy = false;
let destroyed = false;
let resultsShown = false;
let timerId = null;
let timerRemaining = 0;
let timerTotal = 0;
let autoRollId = null;
let feedback = null;
let els = {};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function subjectInfo(key) {
  const meta = store.meta || {};
  return (
    (meta.subjects || {})[key] || {
      key,
      name: key || '知识',
      icon: '❓',
      color: '#4f7cff',
      soft: '#eaf0ff',
      desc: '',
    }
  );
}

function chipCategory(subjectKey, categoryKey) {
  if (!categoryKey) return null;
  const list = ((store.meta || {}).categories || {})[subjectKey] || [];
  return list.find((c) => c.key === categoryKey) || null;
}

function typeInfo(key) {
  const types = (store.meta || {}).questionTypes || {};
  return types[key || 'choice'] || { name: key === 'judge' ? '判断题' : '单选题', icon: key === 'judge' ? '✅' : '🅰️' };
}

function playerName(player) {
  return player ? player.name : '玩家';
}

function nl2br(text) {
  return escapeHtml(text).replace(/\n/g, '<br>');
}

function levelInfo(level) {
  const list = (store.meta && store.meta.levels) || [];
  return list[level - 1] || { level, name: `Lv.${level}`, icon: '🏠' };
}

function landMeta(key) {
  const list = (store.meta && store.meta.landTypes) || [];
  return (
    list.find((l) => l.key === key) || {
      key: key || 'residential',
      name: '居民用地',
      icon: '🏠',
      color: '#4f7cff',
      soft: '#eaf0ff',
      desc: '',
    }
  );
}

// 土地等级表：空地 + 各级建筑（含租金与造价）
function levelsTable(levels, { currentLevel = -1, nextLevel = -1, showCost = true } = {}) {
  if (!Array.isArray(levels) || !levels.length) return '';
  return `<div class="rent-table">
    ${levels
      .map((l) => {
        const cls = l.level === currentLevel ? 'current' : l.level === nextLevel ? 'next' : '';
        return `<div class="rent-cell ${cls}">
          <span class="rc-level">${l.icon || '🏠'} ${escapeHtml(l.name || `Lv.${l.level}`)}</span>
          <b>💰 ${l.rent}</b>
          ${showCost && l.cost ? `<small>🏗️ ${l.cost}</small>` : ''}
        </div>`;
      })
      .join('')}
  </div>`;
}

function landChip(pending) {
  if (!pending || !pending.landType) return '';
  const land = landMeta(pending.landType);
  return `<div class="land-chip" style="--lc:${land.color};--lc-soft:${land.soft}">
    <span class="lc-icon">${land.icon}</span>
    <span class="lc-text"><b>${escapeHtml(pending.landName || land.name)}</b>${land.desc ? ` · ${escapeHtml(land.desc)}` : ''}</span>
  </div>`;
}

export async function renderGame(host) {
  hostEl = host;
  destroyed = false;
  resultsShown = false;
  busy = false;
  feedback = null;
  state = null;
  gameInfo = null;

  host.innerHTML = `
    <div class="game-screen">
      <div class="game-canvas" id="board-container"></div>
      <header class="game-topbar">
        <button class="game-pill" data-role="quit">← 退出</button>
        <div class="game-pill game-title">🎲 知识大富翁 <span class="g-map" id="map-label"></span> <span class="g-round" id="round-label">准备中…</span></div>
        <div class="game-tools">
          <button class="icon-btn" data-role="overview" title="查看整张地图">🗺️</button>
          <button class="icon-btn" data-role="focus" title="跟随当前棋子">🎯</button>
          <button class="icon-btn" data-role="sound" title="音效开关">${sfx.muted ? '🔇' : '🔊'}</button>
          <button class="icon-btn" data-role="rules" title="玩法说明">❔</button>
        </div>
      </header>
      <div class="players-strip" id="players-strip"></div>
      <div class="turn-banner" id="turn-banner"></div>
      <aside class="game-panel"><div class="panel-scroll" id="panel-scroll"></div></aside>
      <div class="game-log">
        <div class="log-title">📜 冒险日志</div>
        <div class="log-list" id="log-list"></div>
      </div>
      <div class="game-legend">
        <span>✅ 答对才能掷骰子</span>
        <span>💤 答错本轮停留</span>
        <span>⭐ 难度越高积分越多</span>
        <span>🏠 买地盖房收租金</span>
        <span>🟩 路边空地只占一步不能买</span>
      </div>
    </div>`;

  els = {
    board: host.querySelector('#board-container'),
    panel: host.querySelector('#panel-scroll'),
    players: host.querySelector('#players-strip'),
    log: host.querySelector('#log-list'),
    banner: host.querySelector('#turn-banner'),
    round: host.querySelector('#round-label'),
  };

  bindTopbar();

  els.panel.innerHTML = `<div class="loading-card"><div class="spinner"></div><span>正在进入棋盘…</span></div>`;

  try {
    const res = await api.get('/games/active');
    if (destroyed) return;
    if (!res.game || !res.state) {
      toast('没有找到进行中的游戏，先开一局吧！', 'info');
      location.hash = '#/home';
      return;
    }
    gameInfo = res.game;
    state = res.state;
    store.activeGame = gameInfo;

    try {
      scene = createBoardScene(els.board, {
        board: (state.map && state.map.tiles) || (store.meta && store.meta.board) || [],
        subjects: (store.meta && store.meta.subjects) || {},
      });
      scene.updateState(state);
      // 开局先看全图，掷骰子或点「定位」时再聚焦当前棋子
    } catch (err) {
      console.warn('3D 场景创建失败，使用简易棋盘', err);
      scene = null;
      renderFallbackBoard();
    }

    renderHud();
    renderLogs();
    renderPanel();

    if (state.phase === 'finished') {
      finishGame(true);
      return;
    }
    if (state.players[state.current] && state.players[state.current].isBot) {
      runBots();
    } else if (state.phase === 'awaiting_answer') {
      startTimer();
    }
  } catch (err) {
    if (destroyed) return;
    els.panel.innerHTML = `<div class="page-error">进入游戏失败：${escapeHtml(err.message)}<br><br><a class="btn btn-primary" href="#/home">返回首页</a></div>`;
  }
}

export function destroyGame() {
  destroyed = true;
  clearTimer();
  cancelAutoRoll();
  closeModal(true);
  if (scene) {
    try {
      scene.dispose();
    } catch {}
    scene = null;
  }
  hostEl = null;
  gameInfo = null;
  state = null;
  feedback = null;
  busy = false;
  resultsShown = false;
  els = {};
}

/* 顶部操作 */
function bindTopbar() {
  const quitBtn = hostEl.querySelector('[data-role="quit"]');
  quitBtn.onclick = async () => {
    const ok = await confirmDialog({
      title: '要退出这局冒险吗？',
      message: '退出后本局进度会被放弃，不会计入战绩。',
      confirmText: '退出游戏',
      danger: true,
      icon: '🚪',
    });
    if (!ok) return;
    try {
      if (gameInfo) await api.post(`/games/${gameInfo.id}/quit`);
    } catch {}
    store.activeGame = null;
    location.hash = '#/home';
  };

  const soundBtn = hostEl.querySelector('[data-role="sound"]');
  soundBtn.onclick = () => {
    const muted = sfx.toggle();
    soundBtn.textContent = muted ? '🔇' : '🔊';
    toast(muted ? '音效已关闭' : '音效已开启', 'info', 1200);
  };

  hostEl.querySelector('[data-role="rules"]').onclick = showRules;

  const overviewBtn = hostEl.querySelector('[data-role="overview"]');
  if (overviewBtn)
    overviewBtn.onclick = () => {
      sfx.click();
      if (scene) scene.fitAll();
      toast('🗺️ 已切换到地图全览，可以拖动查看整张地图', 'info', 1600);
    };
  const focusBtn = hostEl.querySelector('[data-role="focus"]');
  if (focusBtn)
    focusBtn.onclick = () => {
      sfx.click();
      if (scene) scene.focusActive();
      toast('🎯 镜头已跟随当前棋子', 'info', 1400);
    };
}

function showRules() {
  const settings = (store.meta && store.meta.settings) || {};
  const { card, close } = openModal(
    `<div class="modal-head">
      <div><h3>🎮 知识大富翁 · 玩法</h3><p>答对题目，掷骰子，买下知识地盘！</p></div>
      <button class="modal-close" data-close>✕</button>
    </div>
    <div class="rules-grid">
      <div class="rule-step"><span class="rs-icon">❓</span><div><b>1. 每回合先答题</b><span>题目来自数学、语文、英语、科学，难度不同积分不同：简单 ${settings.rewards ? settings.rewards[1] : 20} 分、中等 ${settings.rewards ? settings.rewards[2] : 30} 分、挑战 ${settings.rewards ? settings.rewards[3] : 45} 分。</span></div></div>
      <div class="rule-step"><span class="rs-icon">🎲</span><div><b>2. 答对才能掷骰子</b><span>答对后获得一次掷骰机会，在棋盘上前进；答错则本轮停留，轮到下一位玩家。</span></div></div>
      <div class="rule-step"><span class="rs-icon">🌱</span><div><b>3. 用积分买地</b><span>可购买的路边地块分四类土地：🏪 商业、🏠 居民、🏭 工业、🎓 教育。走到无主地块可花积分买下，先得到一块空地；地价和租金随土地类型、地图主题而不同。穿插其间的绿化空地只占一步，不能购买。</span></div></div>
      <div class="rule-step"><span class="rs-icon">🏗️</span><div><b>4. 踩到自己的地就能盖房</b><span>再停到自己的空地时，可以花钱盖起第 1 栋建筑（不同土地、不同主题的建筑都不一样）；继续停上来可升到 4 级，等级越高租金越高。空地也会收一点租哦。</span></div></div>
      <div class="rule-step"><span class="rs-icon">🎁</span><div><b>5. 意外惊喜</b><span>幸运星、宝箱、转盘会触发随机事件：奖学金、免费掷骰、护盾、双倍积分等。</span></div></div>
      <div class="rule-step"><span class="rs-icon">🚩</span><div><b>6. 经过起点有奖励</b><span>每经过或停在起点，都会获得积分奖励。</span></div></div>
      <div class="rule-step"><span class="rs-icon">🏆</span><div><b>7. ${state && state.mode === 'free' ? '最后存活者获胜' : '总资产定胜负'}</b><span>${
        state && state.mode === 'free'
          ? '自由模式没有回合上限：付不起租金就会破产出局，名下地产全部归债主。坚持到最后、让所有对手破产，你就是大赢家！'
          : `共 ${state ? state.totalRounds : settings.defaultRounds || 8} 轮，结束后按「剩余积分 + 地产价值」排名，总资产最高者获胜！`
      }</span></div></div>
    </div>
    <div class="modal-actions"><button class="btn btn-primary" data-close>明白啦，继续冒险</button></div>`,
    { wide: true }
  );
  card.querySelectorAll('[data-close]').forEach((btn) => (btn.onclick = () => close()));
}

function renderFallbackBoard() {
  if (!els.board) return;
  const board = (state && state.map && state.map.tiles) || (store.meta && store.meta.board) || [];
  els.board.innerHTML = `<div class="fallback-board"><div class="fb-grid" style="--fb-cols:${
    board.length > 100 ? 20 : board.length > 50 ? 15 : 8
  }">
    ${board
      .map((t) => {
        const land = t.type === 'property' ? landMeta(t.landType) : null;
        return `<div class="fb-tile" title="${escapeHtml(t.name)}" style="border-color:${
          land ? land.color : '#ffd166'
        }">${land ? land.icon : t.icon}</div>`;
      })
      .join('')}
  </div></div>`;
}

/* HUD */
function renderHud() {
  if (!state) return;
  const subjectMeta = state.subject ? subjectInfo(state.subject) : null;
  const catMeta = subjectMeta ? chipCategory(state.subject, state.category) : null;
  const subjectText = subjectMeta
    ? ` · ${subjectMeta.icon} ${subjectMeta.name}${catMeta ? ` · ${catMeta.icon} ${catMeta.name}` : '专项'}`
    : '';
  if (els.round) {
    els.round.textContent =
      state.mode === 'free'
        ? `自由模式 · 第 ${state.round} 轮 · ${gradeLabel(state.grade)}${subjectText}`
        : `第 ${state.round}/${state.totalRounds} 轮 · ${gradeLabel(state.grade)}${subjectText}`;
  }
  const mapLabel = document.getElementById('map-label');
  if (mapLabel) {
    mapLabel.textContent = state.map ? `${state.map.themeIcon || '🗺️'} ${state.map.name}` : '';
  }
  if (els.players) {
    els.players.innerHTML = state.players
      .map((p, i) => {
        const active = i === state.current && state.phase !== 'finished';
        const badges = [];
        if (p.bankrupt) badges.push('<span class="p-badge bankrupt" title="已破产出局">💥 破产</span>');
        if (p.streak >= 2) badges.push(`<span class="p-badge" title="连续答对 ${p.streak} 题">🔥${p.streak}</span>`);
        if (p.doubleNext) badges.push('<span class="p-badge" title="下一题积分翻倍">🎯</span>');
        if (p.shield) badges.push('<span class="p-badge" title="免租护盾">🛡️</span>');
        return `<div class="player-card ${active && !p.bankrupt ? 'active' : ''} ${p.bankrupt ? 'bankrupt' : ''}" style="--pc:${p.color};--pc-soft:${p.color}22">
          <span class="p-avatar" style="background:${p.color}22">
            ${active && !p.bankrupt ? '<span class="p-crown">👑</span>' : ''}${escapeHtml(p.avatar)}
          </span>
          <div class="p-info">
            <div class="p-name">${escapeHtml(playerName(p))}${p.isBot ? '' : '<span class="you">你</span>'}</div>
            <div class="p-points">💰 <b>${p.points}</b><span class="p-lands"> · 🏠 ${(p.lands || []).length}</span></div>
          </div>
          <div class="p-badges">${badges.join('')}</div>
        </div>`;
      })
      .join('');
  }
  setBanner();
}

function setBanner() {
  if (!els.banner) return;
  if (!state || state.phase === 'finished') {
    els.banner.classList.remove('show');
    return;
  }
  const player = state.players[state.current];
  if (!player) return;
  const isBot = player.isBot;
  els.banner.className = `turn-banner show ${isBot ? 'bot' : 'me'}`;
  let label = state.phase === 'awaiting_answer' ? '答题中' : state.phase === 'ready_to_roll' ? '准备掷骰子' : '行动中';
  if (state.phase === 'awaiting_buy') label = '发现地产';
  if (state.phase === 'event') label = '触发事件';
  if (state.phase === 'bonus') label = '获得奖励';
  if (state.phase === 'awaiting_upgrade') label = '可以升级地产';
  els.banner.innerHTML = isBot
    ? `🤖 ${escapeHtml(player.name)} 的回合 · ${label}`
    : `🎯 轮到你了 · ${label}`;
}

function renderLogs() {
  if (!els.log || !state) return;
  const logs = (state.log || []).slice(0, 14);
  if (!logs.length) {
    els.log.innerHTML = '<div class="log-item"><span class="log-icon">✨</span><span class="log-text">冒险刚刚开始…</span></div>';
    return;
  }
  els.log.innerHTML = logs
    .map(
      (item, i) =>
        `<div class="log-item ${i === 0 ? 'new' : ''}"><span class="log-icon">${escapeHtml(
          item.icon || '•'
        )}</span><span class="log-text">${escapeHtml(item.text)}</span></div>`
    )
    .join('');
}

/* 面板路由 */
function roundBadge(round) {
  return `<span class="panel-round">${
    state && state.mode === 'free' ? `第 ${round} 轮 · 自由` : `第 ${round}/${state ? state.totalRounds : '?'} 轮`
  }</span>`;
}

function turnHead(player, subtitle, round) {
  return `<div class="panel-turn">
    <span class="panel-turn-avatar" style="background:${player.color}22">${escapeHtml(player.avatar)}</span>
    <div class="panel-turn-name">
      <b>${escapeHtml(player.name)}${player.isBot ? ' 🤖' : '（你）'}</b>
      <span>${escapeHtml(subtitle)}</span>
    </div>
    ${roundBadge(round || (state ? state.round : 1))}
  </div>`;
}

function chipsFor(question, pointsLabel) {
  const subject = subjectInfo(question.subject);
  const cat = chipCategory(question.subject, question.category);
  const type = typeInfo(question.type);
  return `<div class="question-meta">
    <span class="subject-chip" style="--sc:${subject.color};--sc-soft:${subject.soft}">${subject.icon} ${escapeHtml(
    subject.name
  )}</span>
    ${cat ? `<span class="category-chip">${cat.icon} ${escapeHtml(cat.name)}</span>` : ''}
    ${question.type === 'judge' ? `<span class="type-chip">${type.icon} ${escapeHtml(type.name)}</span>` : ''}
    <span class="difficulty-chip">${'⭐'.repeat(question.difficulty || 1)} ${difficultyLabel(question.difficulty)}</span>
    <span class="points-chip">${pointsLabel || `答对 +${question.points} 分`}</span>
  </div>`;
}

function optionsHtml(options, { answerIndex = null, choice = null, disabled = false, type = 'choice' } = {}) {
  return `<div class="options">
    ${options
      .map((opt, i) => {
        let cls = '';
        let mark = '';
        if (answerIndex !== null) {
          if (i === answerIndex) {
            cls = 'correct';
            mark = '✓';
          } else if (i === choice) {
            cls = 'wrong';
            mark = '✗';
          } else {
            cls = 'dimmed';
          }
        }
        return `<button class="option-btn ${cls}" data-choice="${i}" ${disabled ? 'disabled' : ''}>
          <span class="option-key">${type === 'judge' ? (i === 0 ? '✓' : '✗') : 'ABCD'[i]}</span>
          <span class="option-text">${escapeHtml(opt)}</span>
          <span class="option-mark">${mark}</span>
        </button>`;
      })
      .join('')}
  </div>`;
}

function renderPanel() {
  if (!els.panel || !state) return;
  if (state.phase === 'finished') {
    renderFinishedPanel();
    return;
  }
  const player = state.players[state.current];
  if (!player) return;

  if (player.isBot) {
    renderBotPanel(player);
    return;
  }

  if (feedback) {
    renderFeedbackPanel();
    return;
  }

  if (state.phase === 'awaiting_answer') {
    renderQuestionPanel();
  } else if (state.phase === 'ready_to_roll') {
    renderRollPanel();
  } else if (state.phase === 'awaiting_buy') {
    renderBuyPanel();
  } else if (state.phase === 'event') {
    renderEventPanel();
  } else if (state.phase === 'bonus') {
    renderBonusPanel();
  } else if (state.phase === 'awaiting_upgrade') {
    renderUpgradePanel();
  }
  els.panel.scrollTop = 0;
}

function renderQuestionPanel() {
  const player = state.players[state.current];
  const q = state.question;
  if (!q) {
    els.panel.innerHTML = `${turnHead(player, '题目加载中')}<div class="page-error">题目加载失败，请刷新页面重试</div>`;
    return;
  }
  els.panel.innerHTML = `
    ${turnHead(player, '答对题目，才能掷骰子哦')}
    ${chipsFor(q)}
    <div class="question-text">${nl2br(q.question)}</div>
    <div class="timer-row">
      <div class="timer-bar"><div class="timer-fill" id="timer-fill"></div></div>
      <span class="timer-num" id="timer-num">--</span>
    </div>
    ${optionsHtml(q.options, { type: q.type })}`;
  bindPanelActions();
}

function renderFeedbackPanel() {
  const f = feedback;
  const q = f.question;
  const player = f.player;
  const good = f.correct;
  const extraNotes = [];
  if (f.doubled) extraNotes.push('双倍奖励 ×2');
  if (f.streakBonus) extraNotes.push(`连对奖励 +${f.streakBonus}`);
  els.panel.innerHTML = `
    ${turnHead(player, good ? '答对啦，获得掷骰机会！' : '别灰心，下一题继续加油', f.round)}
    ${chipsFor(q, good ? '答对 +' + f.points + ' 分' : '本轮停留')}
    <div class="question-text">${nl2br(q.question)}</div>
    ${optionsHtml(q.options, { answerIndex: f.answerIndex, choice: f.choice, disabled: true, type: q.type })}
    <div class="answer-feedback ${good ? 'good' : 'bad'}">
      <div class="feedback-title">${good ? '✅ 太棒了，答对啦！' : f.timedOut ? '⏰ 时间到啦，本轮停留' : '💡 差一点点，答错啦'}</div>
      ${
        good
          ? `<div class="feedback-points">+${f.points} 积分${extraNotes.length ? `<small>${extraNotes.join(' · ')}</small>` : ''}</div>`
          : `<div class="explanation"><b>正确答案：</b>${escapeHtml(q.options[f.answerIndex])}</div>`
      }
      ${f.explanation ? `<div class="explanation">💡 ${nl2br(f.explanation)}</div>` : ''}
      <div class="feedback-actions">
        ${
          good
            ? `<button class="btn btn-primary" data-role="roll">掷骰子前进 🎲</button>`
            : `<button class="btn btn-soft" data-role="continue">${f.finished ? '查看结算 🏁' : '知道啦，继续冒险'}</button>`
        }
      </div>
    </div>`;
  bindPanelActions();
  els.panel.scrollTop = 0;
}

function renderRollPanel() {
  const player = state.players[state.current];
  const last = state.lastAnswer;
  const freeRoll = state.question === null;
  els.panel.innerHTML = `
    ${turnHead(player, '准备好了吗？')}
    <div class="dice-panel">
      <div class="dice-big">🎲</div>
      <div class="feedback-title" style="color:#8a6202">${
        freeRoll ? '手气爆棚，免费掷骰一次！' : `答对啦${last && last.points ? `，+${last.points} 积分` : ''}！`
      }</div>
      <div class="dice-hint">${
        freeRoll ? '这次不用答题，直接掷骰子前进一步吧。' : '点击按钮掷骰子，棋子会按照点数向前移动。'
      }</div>
      <button class="btn btn-primary btn-lg" data-role="roll">掷骰子 🎲</button>
    </div>`;
  bindPanelActions();
}

function renderBuyPanel() {
  const player = state.players[state.current];
  const pending = state.pending || {};
  const subject = subjectInfo(pending.subject);
  const affordable = player.points >= pending.price;
  els.panel.innerHTML = `
    ${turnHead(player, '发现一块无主空地')}
    <div class="buy-card">
      <div class="buy-tile">
        <span class="buy-tile-icon">${escapeHtml(pending.landIcon || pending.tileIcon || '🌱')}</span>
        <div>
          <b>${escapeHtml(pending.landName || '待售空地')}</b>
          <span>${subject.icon} ${escapeHtml(subject.name)} · 待售空地</span>
        </div>
      </div>
      ${landChip(pending)}
      <div class="buy-price"><span>地价（买地）</span><b>💰 ${pending.price}</b></div>
      <div class="buy-price"><span>你当前的积分</span><b style="color:${affordable ? '#0f9a68' : '#d63a4e'}">💰 ${player.points}</b></div>
      ${
        pending.levels
          ? `<div class="rent-section">
              <div class="rent-title">📈 这块地的成长路线</div>
              ${levelsTable(pending.levels, { currentLevel: 0 })}
              <div class="field-hint">买下后先是一块空地，踩到自己的地时就能盖房升级，等级越高租金越高。</div>
            </div>`
          : ''
      }
      ${
        affordable
          ? `<div class="buy-actions">
              <button class="btn btn-green" data-role="buy-yes">买下这块地 🌱</button>
              <button class="btn btn-ghost" data-role="buy-no">再想想</button>
            </div>`
          : `<div class="explanation" style="text-align:center">积分还不够哦，再答对几道题就能买下它啦！</div>
             <div class="buy-actions"><button class="btn btn-ghost" data-role="buy-no">继续冒险</button></div>`
      }
    </div>`;
  bindPanelActions();
}

function renderUpgradePanel() {
  const player = state.players[state.current];
  const pending = state.pending || {};
  const subject = subjectInfo(pending.subject);
  const isBuild = !!pending.isBuild;
  const nextIcon = pending.nextLevelIcon || '🏠';
  const nextName = pending.nextLevelName || `Lv.${pending.nextLevel || 2}`;
  const affordable = player.points >= pending.cost;
  const curInfo = isBuild ? { icon: '🌱', name: '空地' } : levelInfo(pending.currentLevel || 1);
  els.panel.innerHTML = `
    ${turnHead(player, isBuild ? '回到自己的空地，可以盖房啦' : '回到自己的地产，可以升级啦')}
    <div class="upgrade-card">
      <div class="buy-tile">
        <span class="buy-tile-icon">${escapeHtml(pending.landIcon || pending.tileIcon || '🏠')}</span>
        <div>
          <b>${escapeHtml(pending.landName || '知识地产')}</b>
          <span>${subject.icon} ${escapeHtml(subject.name)}${isBuild ? ' · 当前 🌱 空地' : ''}</span>
        </div>
      </div>
      ${landChip(pending)}
      <div class="upgrade-flow">
        <span class="uf-level">${curInfo.icon}<b>${escapeHtml(curInfo.name)}</b></span>
        <span class="uf-arrow">→</span>
        <span class="uf-level next">${nextIcon}<b>${escapeHtml(nextName)}</b></span>
      </div>
      <div class="buy-price"><span>${isBuild ? '盖房费用' : '升级费用'}</span><b>💰 ${pending.cost}</b></div>
      <div class="buy-price"><span>你当前的积分</span><b style="color:${affordable ? '#0f9a68' : '#d63a4e'}">💰 ${player.points}</b></div>
      <div class="rent-section">
        <div class="rent-title">📈 ${isBuild ? '盖房后租金变化' : '升级后租金变化'}</div>
        ${levelsTable(pending.levels, { currentLevel: pending.currentLevel, nextLevel: pending.nextLevel })}
      </div>
      ${
        affordable
          ? `<div class="buy-actions">
              <button class="btn btn-primary" data-role="upgrade-yes">${isBuild ? '盖房' : '升级'} ${nextIcon}</button>
              <button class="btn btn-ghost" data-role="upgrade-no">${isBuild ? '先不盖' : '先不升级'}</button>
            </div>`
          : `<div class="explanation" style="text-align:center">积分还不够${isBuild ? '盖房' : '升级'}，再攒一攒吧！</div>
             <div class="buy-actions"><button class="btn btn-ghost" data-role="upgrade-no">继续冒险</button></div>`
      }
    </div>`;
  bindPanelActions();
}

function renderEventPanel() {
  const player = state.players[state.current];
  const event = (state.pending && state.pending.event) || { icon: '✨', title: '神秘事件', text: '发生了一件有趣的事！', effect: {} };
  const bad = event.type === 'negative' || /花掉|付给/.test(event.text || '');
  const points = Number(event.points);
  els.panel.innerHTML = `
    ${turnHead(player, '触发了一个随机事件')}
    <div class="event-card ${bad ? 'bad' : ''}">
      <div class="event-icon">${escapeHtml(event.icon || '✨')}</div>
      <h3>${escapeHtml(event.title || '神秘事件')}</h3>
      ${
        Number.isFinite(points) && points !== 0
          ? `<div class="feedback-points" style="color:${points > 0 ? 'var(--green, #16a97a)' : '#d63a4e'}">${
              points > 0 ? '+' : ''
            }${points} 积分</div>`
          : ''
      }
      <div class="event-text">${nl2br(event.text || '')}</div>
      <button class="btn ${bad ? 'btn-ghost' : 'btn-yellow'}" data-role="ack-event">${
        bad ? '知道啦，下次注意 🍀' : '收下这份惊喜 ✨'
      }</button>
    </div>`;
  bindPanelActions();
}

function renderBonusPanel() {
  const player = state.players[state.current];
  const pending = state.pending || {};
  els.panel.innerHTML = `
    ${turnHead(player, '获得了一个特别奖励')}
    <div class="bonus-card">
      <div class="event-icon">${escapeHtml(pending.tileIcon || '🎁')}</div>
      <h3>${escapeHtml(pending.tileName || '知识宝箱')}</h3>
      <div class="feedback-points">+${pending.points || 0} 积分</div>
      <div class="event-text">${nl2br(pending.text || '获得奖励！')}</div>
      <button class="btn btn-green" data-role="ack-bonus">太棒啦，继续 🎉</button>
    </div>`;
  bindPanelActions();
}

function renderBotPanel(player) {
  const q = state.question;
  els.panel.innerHTML = `
    ${turnHead(player, '机器人正在思考')}
    <div class="bot-panel">
      <div class="bot-avatar" style="background:${player.color}22">${escapeHtml(player.avatar)}</div>
      <h3>${escapeHtml(player.name)} 的回合</h3>
      <p>${q ? '正在认真读题，准备答题…' : '正在移动棋子…'}</p>
      <div class="thinking-dots"><i></i><i></i><i></i></div>
    </div>
    ${q ? `<div class="explanation">📖 ${nl2br(q.question)}</div>` : ''}`;
}

function renderFinishedPanel() {
  if (!state || !state.summary) return;
  const me = state.summary.players.find((p) => !p.isBot) || state.summary.players[0];
  els.panel.innerHTML = `
    <div class="bot-panel">
      <div class="result-trophy">${state.rank === 1 ? '🏆' : state.rank === 2 ? '🥈' : state.rank === 3 ? '🥉' : '🎓'}</div>
      <h3>冒险结束！</h3>
      <p>你的总资产是 <b style="color:var(--orange)">${state.finalScore}</b> 分，获得第 <b>${state.rank}</b> 名。</p>
      <button class="btn btn-primary" data-role="show-results">查看完整结算 🏁</button>
      <a class="btn btn-ghost" href="#/home">回到首页</a>
    </div>`;
  bindPanelActions();
}

/* 交互绑定 */
function bindPanelActions() {
  if (!els.panel) return;
  els.panel.querySelectorAll('.option-btn[data-choice]').forEach((btn) => {
    btn.onclick = () => {
      if (btn.disabled) return;
      sfx.click();
      submitAnswer(Number(btn.dataset.choice));
    };
  });
  const rollBtn = els.panel.querySelector('[data-role="roll"]');
  if (rollBtn) rollBtn.onclick = roll;
  const continueBtn = els.panel.querySelector('[data-role="continue"]');
  if (continueBtn) continueBtn.onclick = continueAfterFeedback;
  const buyYes = els.panel.querySelector('[data-role="buy-yes"]');
  if (buyYes) buyYes.onclick = () => buyDecision(true);
  const buyNo = els.panel.querySelector('[data-role="buy-no"]');
  if (buyNo) buyNo.onclick = () => buyDecision(false);
  const upgradeYes = els.panel.querySelector('[data-role="upgrade-yes"]');
  if (upgradeYes) upgradeYes.onclick = () => upgradeDecision(true);
  const upgradeNo = els.panel.querySelector('[data-role="upgrade-no"]');
  if (upgradeNo) upgradeNo.onclick = () => upgradeDecision(false);
  const ackEvent = els.panel.querySelector('[data-role="ack-event"]');
  if (ackEvent) ackEvent.onclick = acknowledge;
  const ackBonus = els.panel.querySelector('[data-role="ack-bonus"]');
  if (ackBonus) ackBonus.onclick = acknowledge;
  const showResults = els.panel.querySelector('[data-role="show-results"]');
  if (showResults) showResults.onclick = showResultsModal;
}

/* 计时 */
function clearTimer() {
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
  }
}

function cancelAutoRoll() {
  if (autoRollId) {
    clearTimeout(autoRollId);
    autoRollId = null;
  }
}

function scheduleAutoRoll() {
  cancelAutoRoll();
  autoRollId = setTimeout(() => {
    autoRollId = null;
    if (destroyed || busy || !state || state.phase !== 'ready_to_roll') return;
    if (!feedback || !feedback.correct) return;
    roll();
  }, 0);
}

function startTimer() {
  clearTimer();
  if (!state || state.phase !== 'awaiting_answer' || feedback) return;
  if (!state.players[state.current] || state.players[state.current].isBot) return;
  timerTotal = Number((store.meta.settings || {}).questionTime) || 30;
  timerRemaining = timerTotal;
  paintTimer();
  timerId = setInterval(() => {
    timerRemaining -= 1;
    paintTimer();
    if (timerRemaining <= 0) {
      clearTimer();
      submitAnswer(-1, true);
    }
  }, 1000);
}

function paintTimer() {
  const fill = document.getElementById('timer-fill');
  const num = document.getElementById('timer-num');
  if (!fill || !num) return;
  const ratio = Math.max(0, Math.min(1, timerRemaining / timerTotal));
  fill.style.width = `${ratio * 100}%`;
  num.textContent = `${Math.max(0, timerRemaining)}s`;
  const danger = timerRemaining <= 10;
  fill.classList.toggle('danger', danger);
  num.classList.toggle('danger', danger);
}

/* 答题 */
async function submitAnswer(choice, timedOut = false) {
  if (busy || destroyed || !state || state.phase !== 'awaiting_answer') return;
  const q = state.question;
  const player = state.players[state.current];
  if (!q || !player || player.isBot) return;
  busy = true;
  clearTimer();
  cancelAutoRoll();
  const snapshot = {
    question: JSON.parse(JSON.stringify(q)),
    player: { ...player },
    round: state.round,
  };
  els.panel.querySelectorAll('.option-btn').forEach((btn) => {
    btn.disabled = true;
    if (Number(btn.dataset.choice) === choice) btn.classList.add('selected');
  });
  try {
    const res = await api.post(`/games/${gameInfo.id}/answer`, { choice });
    if (destroyed) return;
    state = res.state;
    gameInfo.status = res.gameStatus;
    feedback = {
      ...res,
      question: snapshot.question,
      player: snapshot.player,
      round: snapshot.round,
      timedOut,
      finished: res.gameStatus === 'finished' || state.phase === 'finished',
    };
    if (res.correct) {
      sfx.correct();
      if (res.points > 0) setTimeout(() => sfx.coin(), 260);
    } else {
      sfx.wrong();
    }
    scene?.updateState(state);
    renderHud();
    renderLogs();
    renderFeedbackPanel();
    if (res.correct && !feedback.finished && state.phase === 'ready_to_roll') scheduleAutoRoll();
  } catch (err) {
    toast(err.message, 'error');
    if (state && state.phase === 'awaiting_answer') {
      renderPanel();
      startTimer();
    }
  } finally {
    busy = false;
  }
}

function continueAfterFeedback() {
  if (!state) return;
  cancelAutoRoll();
  const finished = state.phase === 'finished';
  feedback = null;
  if (finished) {
    finishGame();
    return;
  }
  if (state.players[state.current] && state.players[state.current].isBot) {
    renderHud();
    runBots();
  } else {
    renderHud();
    renderPanel();
    if (state.phase === 'awaiting_answer') startTimer();
  }
}

/* 掷骰子 */
async function roll() {
  if (busy || destroyed || !state || state.phase !== 'ready_to_roll') return;
  const player = state.players[state.current];
  if (!player || player.isBot) return;
  busy = true;
  clearTimer();
  cancelAutoRoll();
  feedback = null;
  const btn = els.panel.querySelector('[data-role="roll"]');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '骰子滚动中…';
  }
  let turnEnded = false;
  try {
    const res = await api.post(`/games/${gameInfo.id}/roll`);
    if (destroyed) return;
    sfx.dice();
    if (scene) await scene.rollDice(res.dice, player.key, res.from, res.to);
    else await sleep(650);
    toast(`🎲 你掷出了 ${res.dice} 点！`, 'info', 1300);
    if (scene) {
      sfx.move();
      await scene.moveToken('p0', res.from, res.to, { stepMs: 230 });
    } else {
      await sleep(450);
    }
    if (res.passedStart) {
      sfx.coin();
      toast(`🚩 经过起点，获得 ${res.startBonus} 积分！`, 'success', 1700);
    }
    if (res.accident) {
      sfx.event();
      const lost = Math.abs(Number(res.accident.points) || 0);
      toastHtml(
        `<b>${escapeHtml(res.accident.icon || '⚡')} ${escapeHtml(res.accident.title || '意外事件')}</b><br>${escapeHtml(
          res.accident.text || ''
        )}${lost ? `<br><b>-${lost} 积分</b>` : ''}`,
        'error',
        2600
      );
      await sleep(700);
    }
    state = res.state;
    scene?.updateState(state);
    renderHud();
    renderLogs();
    if (res.gameStatus === 'finished' || state.phase === 'finished') {
      finishGame();
      return;
    }
    if (
      state.phase === 'awaiting_buy' ||
      state.phase === 'awaiting_upgrade' ||
      state.phase === 'event' ||
      state.phase === 'bonus'
    ) {
      if (state.phase === 'event') sfx.event();
      renderPanel();
      return;
    }
    if (res.notice) toast(res.notice, 'info', 2000);
    turnEnded = true;
  } catch (err) {
    toast(err.message, 'error');
    renderPanel();
  } finally {
    busy = false;
  }
  if (destroyed) return;
  if (turnEnded) afterTurn();
}

function afterTurn() {
  if (destroyed || !state) return;
  if (state.phase === 'finished') {
    finishGame();
    return;
  }
  feedback = null;
  if (state.players[state.current] && state.players[state.current].isBot) {
    runBots();
  } else {
    renderPanel();
    if (state.phase === 'awaiting_answer') startTimer();
  }
}

/* 买地 / 事件 / 奖励 */
async function buyDecision(buy) {
  if (busy || destroyed || !state || state.phase !== 'awaiting_buy') return;
  busy = true;
  els.panel.querySelectorAll('button').forEach((b) => (b.disabled = true));
  try {
    const res = await api.post(`/games/${gameInfo.id}/buy`, { buy });
    if (destroyed) return;
    state = res.state;
    if (buy) {
      sfx.coin();
      toast(`🌱 成功买下这块${res.landName || '空地'}！踩到这块空地就能盖房啦。`, 'success', 2400);
    } else {
      toast(`你暂时没有买这块${res.landName || '空地'}。`, 'info', 1800);
    }
    scene?.updateState(state);
    renderHud();
    renderLogs();
    if (res.gameStatus === 'finished' || state.phase === 'finished') {
      finishGame();
      return;
    }
  } catch (err) {
    toast(err.message, 'error');
    renderPanel();
    return;
  } finally {
    busy = false;
  }
  if (destroyed) return;
  afterTurn();
}

async function upgradeDecision(upgrade) {
  if (busy || destroyed || !state || state.phase !== 'awaiting_upgrade') return;
  busy = true;
  els.panel.querySelectorAll('button').forEach((b) => (b.disabled = true));
  try {
    const res = await api.post(`/games/${gameInfo.id}/upgrade`, { upgrade });
    if (destroyed) return;
    state = res.state;
    if (res.upgraded) {
      sfx.coin();
      toast(
        res.isBuild
          ? `🏗️ 这块${res.landName || '地'}上盖起了${res.levelName}，租金 ${res.rent} 积分！`
          : `🏗️ 升级成功！现在这栋建筑是 ${res.levelName}，租金 ${res.rent} 积分。`,
        'success',
        2400
      );
    } else {
      toast(`你暂时没有动这块${res.landName || '地'}。`, 'info', 1800);
    }
    scene?.updateState(state);
    renderHud();
    renderLogs();
    if (res.gameStatus === 'finished' || state.phase === 'finished') {
      finishGame();
      return;
    }
  } catch (err) {
    toast(err.message, 'error');
    renderPanel();
    return;
  } finally {
    busy = false;
  }
  if (destroyed) return;
  afterTurn();
}

async function acknowledge() {
  if (busy || destroyed || !state) return;
  if (state.phase !== 'event' && state.phase !== 'bonus') return;
  busy = true;
  els.panel.querySelectorAll('button').forEach((b) => (b.disabled = true));
  let freeRoll = false;
  try {
    const res = await api.post(`/games/${gameInfo.id}/ack`);
    if (destroyed) return;
    state = res.state;
    freeRoll = !!res.freeRoll;
    if (freeRoll) {
      sfx.event();
      toast('🎲 手气爆棚！不用答题，直接掷骰子吧。', 'event', 2400);
    } else if (res.notice) {
      toast(res.notice, 'info', 1800);
    }
    scene?.updateState(state);
    renderHud();
    renderLogs();
    if (res.gameStatus === 'finished' || state.phase === 'finished') {
      finishGame();
      return;
    }
  } catch (err) {
    toast(err.message, 'error');
    renderPanel();
    return;
  } finally {
    busy = false;
  }
  if (destroyed) return;
  if (freeRoll) {
    renderPanel();
    return;
  }
  afterTurn();
}

/* 机器人回合 */
async function runBots() {
  if (busy || destroyed || !state) return;
  busy = true;
  try {
    let guard = 0;
    while (
      !destroyed &&
      state.phase !== 'finished' &&
      state.players[state.current] &&
      state.players[state.current].isBot &&
      guard++ < 12
    ) {
      const bot = state.players[state.current];
      renderBotPanel(bot);
      setBanner();
      await sleep(480);
      if (destroyed) return;
      const res = await api.post(`/games/${gameInfo.id}/bot-turn`);
      if (destroyed) return;
      await playTimeline(res.timeline || []);
      if (destroyed) return;
      state = res.state;
      gameInfo.status = res.gameStatus;
      scene?.updateState(state);
      renderHud();
      renderLogs();
      if (res.gameStatus === 'finished' || state.phase === 'finished') {
        finishGame();
        return;
      }
      await sleep(180);
    }
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (!destroyed) {
      busy = false;
      if (state && state.phase === 'finished') {
        if (!resultsShown) finishGame();
      } else if (state && state.phase === 'ready_to_roll') {
        renderPanel();
      } else if (state && state.players[state.current] && !state.players[state.current].isBot) {
        renderPanel();
        if (state.phase === 'awaiting_answer') startTimer();
      }
    }
  }
}

async function playTimeline(items) {
  for (const item of items) {
    if (destroyed) return;
    const player =
      state.players[item.playerIndex] || state.players.find((p) => p.key === item.playerKey) || { name: '机器人' };
    if (item.kind === 'answer') {
      if (item.correct) {
        toast(`✅ ${playerName(player)} 答对了，+${item.points} 分`, 'success', 1400);
      } else {
        toast(`💤 ${playerName(player)} 答错了，本轮停留`, 'error', 1500);
      }
      await sleep(520);
    } else if (item.kind === 'dice') {
      sfx.dice();
      if (scene) {
        scene.setActive(item.playerKey);
        await scene.rollDice(item.value, item.playerKey, item.from, item.to);
      } else {
        await sleep(600);
      }
      toast(`🎲 ${playerName(player)} 掷出了 ${item.value} 点`, 'info', 1200);
      await sleep(160);
    } else if (item.kind === 'move') {
      if (scene) {
        sfx.move();
        await scene.moveToken(item.playerKey, item.from, item.to, { stepMs: 200 });
      } else {
        await sleep(420);
      }
      if (item.passedStart) {
        sfx.coin();
        toast(`🚩 ${playerName(player)} 经过起点，+${item.startBonus} 积分`, 'success', 1400);
      }
      await sleep(140);
    } else if (item.kind === 'buy') {
      if (item.accepted) {
        sfx.coin();
        toast(`🌱 ${playerName(player)} 买下了这块${item.landName || '空地'}`, 'success', 1500);
      } else {
        toast(`${playerName(player)} 暂时没有买这块${item.landName || '空地'}`, 'info', 1300);
      }
      await sleep(420);
    } else if (item.kind === 'rent') {
      sfx.coin();
      toast(`💰 ${playerName(player)} 向 ${item.owner} 支付 ${item.amount} 积分租金`, 'event', 1800);
      await sleep(520);
    } else if (item.kind === 'bankrupt') {
      sfx.event();
      toast(`💥 ${item.playerName} 无力支付租金，破产出局！`, 'error', 2400);
      await sleep(900);
    } else if (item.kind === 'upgrade') {
      sfx.coin();
      toast(
        item.isBuild
          ? `🏗️ ${playerName(player)} 在这块${item.landName || '地'}上盖起了${item.levelName}，租金 ${item.rent}`
          : `🏗️ ${playerName(player)} 把这块${item.landName || '地'}上的建筑升级为 ${item.levelName}，租金涨到 ${item.rent}`,
        'success',
        1800
      );
      await sleep(520);
    } else if (item.kind === 'gap') {
      toast(`🟩 ${playerName(player)} 停在路边空地，不能购买`, 'info', 1200);
      await sleep(320);
    } else if (item.kind === 'event') {
      sfx.event();
      toastHtml(
        `<b>${escapeHtml(item.icon || '✨')} ${escapeHtml(item.title || '事件')}</b><br>${escapeHtml(
          item.text || ''
        )}${item.points ? `<br><b>+${item.points} 积分</b>` : ''}`,
        'event',
        2200
      );
      await sleep(850);
    } else if (item.kind === 'accident') {
      sfx.event();
      toastHtml(
        `<b>${escapeHtml(item.icon || '⚡')} ${escapeHtml(item.title || '意外事件')}</b><br>${escapeHtml(
          item.text || ''
        )}${item.points ? `<br><b>-${Math.abs(item.points)} 积分</b>` : ''}`,
        'error',
        2400
      );
      await sleep(900);
    } else if (item.kind === 'bonus') {
      sfx.coin();
      toast(`🎁 ${playerName(player)} 在「${item.tileName}」获得 ${item.points} 积分`, 'success', 1600);
      await sleep(450);
    } else if (item.kind === 'shield') {
      toast('🛡️ 免租护盾生效，这次不用付租金！', 'info', 1600);
      await sleep(380);
    } else if (item.kind === 'freeRoll') {
      sfx.event();
      toast('🎲 手气爆棚，获得一次免费掷骰机会！', 'event', 1800);
      await sleep(700);
    }
  }
}

/* 结算 */
function finishGame(silent = false) {
  if (!state || state.phase !== 'finished') return;
  clearTimer();
  busy = false;
  scene?.updateState(state);
  renderHud();
  renderLogs();
  renderFinishedPanel();
  if (els.banner) els.banner.classList.remove('show');
  if (!resultsShown) {
    resultsShown = true;
    if (state.rank === 1) {
      sfx.win();
      confetti({ count: 200 });
    } else {
      sfx.lose();
    }
    showResultsModal();
    store.loadMe().catch(() => {});
  } else if (!silent) {
    showResultsModal();
  }
}

function showResultsModal() {
  if (!state || !state.summary) return;
  const players = state.summary.players || [];
  const me = players.find((p) => !p.isBot);
  const rank = state.rank;
  const freeMode = state.mode === 'free' || state.summary.mode === 'free';
  const bankrupt = !!(me && me.bankrupt);
  const titles = bankrupt
    ? { icon: '💥', title: '破产出局，下次再战！', sub: '积分不够支付租金，下次记得多囤一点知识金币。' }
    : rank === 1
      ? freeMode
        ? { icon: '🏆', title: '最后的赢家！', sub: '所有对手都破产出局，你坚持到了最后！' }
        : { icon: '🏆', title: '冠军！你是知识首富', sub: '太厉害了，答题和买地都难不倒你！' }
      : rank === 2
        ? { icon: '🥈', title: '第二名，超级棒！', sub: '离冠军只差一点点，再来一局一定行！' }
        : rank === 3
          ? { icon: '🥉', title: '第三名，登上领奖台！', sub: '你的知识金币已经闪闪发光啦。' }
          : { icon: '🎓', title: '冒险完成，继续加油！', sub: '每一道题都让你更聪明，下次一定能赢！' };

  const { card } = openModal(
    `<div class="result-modal">
      <div class="result-hero">
        <div class="result-trophy">${titles.icon}</div>
        <h2>${titles.title}</h2>
        <div class="result-sub">${titles.sub}</div>
        ${state.map ? `<div class="result-map">🗺️ ${escapeHtml(state.map.themeIcon || '')} ${escapeHtml(state.map.name)}${String(state.map.name || '').includes('步') ? '' : ` · ${state.map.size} 步`} · ${freeMode ? '自由模式' : `${state.summary.rounds || state.totalRounds} 轮`}</div>` : ''}
      </div>
      <div class="result-table">
        ${players
          .map(
            (p) => `<div class="result-row ${!p.isBot ? 'me' : ''} ${p.bankrupt ? 'bankrupt' : ''}">
              <span class="rank">${p.rank === 1 ? '👑' : p.rank}</span>
              <span class="avatar">${escapeHtml(p.avatar)}</span>
              <span class="rr-name">${escapeHtml(p.name)}${p.isBot ? '' : '（你）'}${p.bankrupt ? '<em class="rr-bankrupt">破产</em>' : ''}<span>🏠 ${p.lands.length} 块地产 · ✅ ${p.correct}/${p.answered}</span></span>
              <span class="rr-total">${p.total}<span>${p.bankrupt ? '已破产出局' : `积分 ${p.points} + 地产 ${p.landValue}`}</span></span>
            </div>`
          )
          .join('')}
      </div>
      <div class="result-actions">
        <button class="btn btn-primary" data-role="restart">再来一局 🎲</button>
        <button class="btn btn-ghost" data-role="home">回到首页</button>
      </div>
    </div>`,
    { wide: true, closable: false }
  );

  card.querySelector('[data-role="home"]').onclick = () => {
    closeModal(true);
    store.loadMe().catch(() => {});
    location.hash = '#/home';
  };
  card.querySelector('[data-role="restart"]').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '正在准备新棋盘…';
    try {
      const res = await api.post('/games', {
        grade: gameInfo.grade,
        mode: state.mode || 'rounds',
        bots: Math.max(1, state.players.length - 1),
        rounds: state.totalRounds || undefined,
        mapId: gameInfo.mapId,
        character: ((state.players || []).find((p) => !p.isBot) || {}).character,
      });
      closeModal(true);
      gameInfo = res.game;
      state = res.state;
      store.activeGame = gameInfo;
      resultsShown = false;
      feedback = null;
      busy = false;
      scene?.updateState(state);
      renderHud();
      renderLogs();
      renderPanel();
      if (state.players[state.current] && state.players[state.current].isBot) runBots();
      else startTimer();
      toast('新的冒险开始啦，加油！', 'success');
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = '再来一局 🎲';
    }
  };
}
