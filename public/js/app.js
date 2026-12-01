import { api, getToken, setToken, clearToken, escapeHtml, gradeLabel, formatDate, timeAgo } from './api.js';
import { store } from './store.js';
import { toast, openModal, closeModal, confirmDialog, loadingCard, emptyState, confetti } from './ui.js';
import { sfx } from './sfx.js';

const appEl = document.getElementById('app');
const headerEl = document.getElementById('site-header');
const pageView = document.getElementById('page-view');

let current = { name: null, cleanup: null };
let routeToken = 0;

const SUBJECT_TIPS = {
  math: '口算、图形、应用题，越算越聪明',
  chinese: '字词、古诗、阅读，感受文字之美',
  english: '单词、句型、口语，开口说英语',
  science: '自然、实验、发现，满足好奇心',
};
const SUBJECT_EMOJI = { math: '🔢', chinese: '📖', english: '🔤', science: '🔬' };
const RANK_MEDALS = ['🥇', '🥈', '🥉'];

function boot() {
  appEl.innerHTML = `
    <header id="site-header" class="site-header" style="display:none"></header>
    <main id="page-view">
      <div class="page page-narrow">
        <div class="loading-card"><div class="spinner"></div><span>正在准备知识冒险…</span></div>
      </div>
    </main>`;
  // 重新获取节点引用
  window.__bpHeader = document.getElementById('site-header');
  window.__bpPage = document.getElementById('page-view');
  init();
}

const headerHost = () => window.__bpHeader || headerEl;
const pageHost = () => window.__bpPage || pageView;

async function init() {
  try {
    await store.loadMeta();
  } catch (e) {
    pageHost().innerHTML = `<div class="page page-narrow"><div class="page-error">😵 无法连接服务器：${escapeHtml(
      e.message
    )}<br><br><button class="btn btn-primary" onclick="location.reload()">重新加载</button></div></div>`;
    return;
  }
  if (getToken()) {
    try {
      await store.loadMe();
    } catch {
      clearToken();
      store.clear();
    }
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('bp:unauthorized', () => {
    clearToken();
    store.clear();
    toast('登录已过期，请重新登录', 'error');
    navigate('#/login');
  });
  route();
}

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/home';
  const [path, query] = raw.split('?');
  return { path, params: new URLSearchParams(query || '') };
}

function navigate(hash, force = false) {
  if (location.hash === hash) {
    if (force) route();
    return;
  }
  location.hash = hash;
}

async function route() {
  const token = ++routeToken;
  const { path } = parseHash();

  if (current.cleanup) {
    try {
      current.cleanup();
    } catch {}
    current.cleanup = null;
  }
  document.body.classList.remove('route-game');
  headerHost().style.display = 'none';
  pageHost().className = '';
  pageHost().innerHTML = '';

  if (!store.user && getToken()) {
    try {
      await store.loadMe();
    } catch {
      clearToken();
      store.clear();
    }
  }
  if (token !== routeToken) return;

  const loggedIn = !!store.user;
  if (!loggedIn && path !== '/login') {
    navigate('#/login');
    return;
  }
  if (loggedIn && path === '/login') {
    navigate('#/home');
    return;
  }
  if (path === '/admin' && (!store.user || store.user.role !== 'admin')) {
    toast('需要管理员权限才能进入后台', 'error');
    navigate('#/home');
    return;
  }

  current.name = path;

  if (path === '/login') {
    renderLogin();
    return;
  }

  renderHeader(path);
  headerHost().style.display = 'flex';

  if (path === '/home' || path === '/') {
    await renderHome();
  } else if (path === '/rank') {
    await renderRank();
  } else if (path === '/history') {
    await renderHistory();
  } else if (path === '/profile') {
    renderProfile();
  } else if (path === '/game') {
    document.body.classList.add('route-game');
    try {
      const game = await import('./game.js');
      if (token !== routeToken) return;
      await game.renderGame(pageHost());
      current.cleanup = () => game.destroyGame();
    } catch (e) {
      console.error(e);
      pageHost().innerHTML = `<div class="page"><div class="page-error">棋盘加载失败：${escapeHtml(
        e.message
      )}<br><br><button class="btn btn-primary" onclick="location.hash='#/home'">返回首页</button></div></div>`;
    }
  } else if (path === '/admin') {
    try {
      const admin = await import('./admin.js');
      if (token !== routeToken) return;
      await admin.renderAdmin(pageHost());
      current.cleanup = () => admin.destroyAdmin();
    } catch (e) {
      console.error(e);
      pageHost().innerHTML = `<div class="page"><div class="page-error">后台加载失败：${escapeHtml(e.message)}</div></div>`;
    }
  } else {
    pageHost().innerHTML = `<div class="page"><div class="page-error">页面不存在<br><br><a class="btn btn-primary" href="#/home">回到首页</a></div></div>`;
  }
}

/* =========================================================
   顶部导航
   ========================================================= */
function renderHeader(path) {
  const user = store.user;
  const grade = user ? gradeLabel(user.grade) : '';
  const activeMap = { '/home': '/home', '/rank': '/rank', '/history': '/history', '/admin': '/admin', '/profile': '/profile' };
  const active = activeMap[path] || '';
  headerHost().style.display = 'flex';
  headerHost().innerHTML = `
    <a href="#/home" class="brand">
      <span class="brand-mark">🎲</span>
      <span class="brand-name">${escapeHtml(store.meta.siteName || '知识大富翁')}</span>
    </a>
    <nav class="site-nav">
      <a href="#/home" class="nav-link ${active === '/home' ? 'active' : ''}">开始冒险</a>
      <a href="#/rank" class="nav-link ${active === '/rank' ? 'active' : ''}">排行榜</a>
      <a href="#/history" class="nav-link ${active === '/history' ? 'active' : ''}">我的战绩</a>
      ${user && user.role === 'admin' ? `<a href="#/admin" class="nav-link ${active === '/admin' ? 'active' : ''}">管理后台</a>` : ''}
    </nav>
    <div class="header-right">
      <button class="sound-btn" data-role="sound" title="音效开关">${sfx.muted ? '🔇' : '🔊'}</button>
      ${
        user
          ? `<div class="user-menu" id="user-menu">
              <button class="user-chip" data-role="user-toggle">
                <span class="avatar">${escapeHtml(user.avatar)}</span>
                <span class="user-meta"><b>${escapeHtml(user.display_name)}</b><span>${grade}</span></span>
              </button>
              <div class="user-dropdown">
                <button class="dropdown-item" data-nav="#/profile">👤 个人资料</button>
                <button class="dropdown-item" data-nav="#/history">📜 我的战绩</button>
                ${user.role === 'admin' ? '<button class="dropdown-item" data-nav="#/admin">🛠️ 管理后台</button>' : ''}
                <div class="dropdown-sep"></div>
                <button class="dropdown-item danger" data-role="logout">🚪 退出登录</button>
              </div>
            </div>`
          : `<div class="header-login"><a class="btn btn-primary btn-sm" href="#/login">登录</a></div>`
      }
    </div>`;

  headerHost().querySelector('[data-role="sound"]').onclick = (e) => {
    const muted = sfx.toggle();
    e.currentTarget.textContent = muted ? '🔇' : '🔊';
    toast(muted ? '音效已关闭' : '音效已开启', 'info', 1400);
  };

  const userMenu = headerHost().querySelector('#user-menu');
  if (userMenu) {
    const toggle = userMenu.querySelector('[data-role="user-toggle"]');
    toggle.onclick = (e) => {
      e.stopPropagation();
      userMenu.classList.toggle('open');
    };
    document.addEventListener('click', function closeMenu(ev) {
      if (!userMenu.isConnected) {
        document.removeEventListener('click', closeMenu);
        return;
      }
      if (!userMenu.contains(ev.target)) userMenu.classList.remove('open');
    });
    userMenu.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.onclick = () => {
        userMenu.classList.remove('open');
        navigate(btn.dataset.nav);
      };
    });
    const logoutBtn = userMenu.querySelector('[data-role="logout"]');
    if (logoutBtn)
      logoutBtn.onclick = async () => {
        const ok = await confirmDialog({
          title: '要退出登录吗？',
          message: '下次回来继续你的知识冒险吧！',
          confirmText: '退出',
          icon: '🚪',
        });
        if (!ok) return;
        clearToken();
        store.clear();
        toast('已退出登录', 'success');
        navigate('#/login');
      };
  }
}

/* =========================================================
   登录 / 注册
   ========================================================= */
function renderLogin() {
  headerHost().style.display = 'none';
  const meta = store.meta;
  let mode = 'login';
  let selectedAvatar = '🦊';
  let selectedGrade = 3;

  pageHost().className = '';
  pageHost().innerHTML = `
    <div class="login-page">
      <div class="login-left">
        <div class="login-brand">
          <span class="brand-mark">🎲</span>
          <span class="brand-name">${escapeHtml(meta.siteName || '知识大富翁')}</span>
        </div>
        <div class="login-hero">
          <h1>边玩边学，<br>让<em>知识</em>变成金币！</h1>
          <p>一款为小学生设计的知识冒险棋盘游戏。答对数学、语文、英语、科学题目，掷骰子前进，用积分买下属于你的知识地盘。</p>
          <div class="login-features">
            <span class="login-feature">🎲 3D 卡通棋盘</span>
            <span class="login-feature">📚 1-6 年级题库</span>
            <span class="login-feature">🏆 战绩与排行榜</span>
            <span class="login-feature">🎁 随机惊喜事件</span>
          </div>
          <div class="login-art">
            <div class="art-ring"></div>
            <div class="art-ring inner"></div>
            <div class="float-card c1">🔢</div>
            <div class="float-card c2">📖</div>
            <div class="float-card c3">🔤</div>
            <div class="float-card c4">🔬</div>
            <div class="float-card c5">🌟</div>
            <div class="float-dice">🎲</div>
          </div>
        </div>
      </div>
      <div class="login-right">
        <div class="login-card">
          <h2 id="login-title">欢迎回来！</h2>
          <p class="login-sub" id="login-sub">登录后继续你的知识冒险</p>
          <div class="login-tabs">
            <button class="login-tab active" data-mode="login">登录</button>
            <button class="login-tab" data-mode="register">注册新账号</button>
          </div>
          <div id="login-form-host"></div>
          <div class="demo-accounts">
            <p>想先试试？点击填入体验账号：</p>
            <div class="demo-list">
              <button class="demo-btn" data-demo="xiaoming">小明 · 三年级</button>
              <button class="demo-btn" data-demo="xiaohua">小华 · 四年级</button>
              <button class="demo-btn" data-demo="admin">管理员 · 后台</button>
            </div>
          </div>
        </div>
      </div>
    </div>`;

  const host = pageHost().querySelector('#login-form-host');
  const title = pageHost().querySelector('#login-title');
  const sub = pageHost().querySelector('#login-sub');
  const tabs = pageHost().querySelectorAll('.login-tab');

  const DEMOS = {
    xiaoming: { username: 'xiaoming', password: '123456' },
    xiaohua: { username: 'xiaohua', password: '123456' },
    admin: { username: 'admin', password: 'admin123' },
  };

  function drawForm() {
    if (mode === 'login') {
      host.innerHTML = `
        <form class="login-form" id="form-login">
          <div class="field"><label>用户名</label><input class="input" name="username" placeholder="请输入用户名" autocomplete="username" required></div>
          <div class="field"><label>密码</label><input class="input" type="password" name="password" placeholder="请输入密码" autocomplete="current-password" required></div>
          <div class="login-error hidden" id="login-error"></div>
          <button class="btn btn-primary btn-lg btn-block" type="submit">登录并开始冒险 🚀</button>
        </form>`;
      const form = host.querySelector('#form-login');
      form.onsubmit = async (e) => {
        e.preventDefault();
        const btn = form.querySelector('button[type="submit"]');
        const err = form.querySelector('#login-error');
        const fd = new FormData(form);
        const username = String(fd.get('username') || '').trim();
        const password = String(fd.get('password') || '');
        if (!username || !password) {
          err.textContent = '请输入用户名和密码';
          err.classList.remove('hidden');
          return;
        }
        btn.disabled = true;
        btn.textContent = '正在登录…';
        try {
          const res = await api.post('/auth/login', { username, password });
          setToken(res.token);
          store.setUser(res.user);
          try {
            await store.loadMe();
          } catch {}
          sfx.click();
          toast(`欢迎回来，${res.user.display_name}！`, 'success');
          navigate('#/home');
        } catch (error) {
          err.textContent = error.message;
          err.classList.remove('hidden');
          btn.disabled = false;
          btn.textContent = '登录并开始冒险 🚀';
        }
      };
    } else {
      const avatars = store.meta.avatars || ['🦊'];
      host.innerHTML = `
        <form class="login-form" id="form-register">
          <div class="field"><label>用户名 <span class="tiny muted">（3-20 位字母/数字/下划线）</span></label><input class="input" name="username" placeholder="例如 xiaoming" autocomplete="username" required></div>
          <div class="field"><label>昵称</label><input class="input" name="displayName" placeholder="给自己取个好听的名字" maxlength="12" required></div>
          <div class="field"><label>密码 <span class="tiny muted">（至少 6 位）</span></label><input class="input" type="password" name="password" placeholder="设置密码" autocomplete="new-password" required></div>
          <div class="field">
            <label>选择年级</label>
            <select class="select" name="grade">${store.meta.grades
              .map((g) => `<option value="${g}" ${g === selectedGrade ? 'selected' : ''}>${gradeLabel(g)}</option>`)
              .join('')}</select>
          </div>
          <div class="field">
            <label>选一个头像</label>
            <div class="avatar-picker" id="reg-avatars">${avatars
              .map(
                (a) =>
                  `<button type="button" class="avatar-choice ${a === selectedAvatar ? 'active' : ''}" data-avatar="${a}">${a}</button>`
              )
              .join('')}</div>
          </div>
          <div class="login-error hidden" id="login-error"></div>
          <button class="btn btn-primary btn-lg btn-block" type="submit">创建账号，出发！🎈</button>
        </form>`;
      const form = host.querySelector('#form-register');
      form.querySelectorAll('.avatar-choice').forEach((btn) => {
        btn.onclick = () => {
          selectedAvatar = btn.dataset.avatar;
          form.querySelectorAll('.avatar-choice').forEach((b) => b.classList.toggle('active', b === btn));
        };
      });
      form.onsubmit = async (e) => {
        e.preventDefault();
        const btn = form.querySelector('button[type="submit"]');
        const err = form.querySelector('#login-error');
        const fd = new FormData(form);
        const payload = {
          username: String(fd.get('username') || '').trim(),
          displayName: String(fd.get('displayName') || '').trim(),
          password: String(fd.get('password') || ''),
          grade: Number(fd.get('grade')),
          avatar: selectedAvatar,
        };
        btn.disabled = true;
        btn.textContent = '正在创建…';
        try {
          const res = await api.post('/auth/register', payload);
          setToken(res.token);
          store.setUser(res.user);
          try {
            await store.loadMe();
          } catch {}
          toast('账号创建成功，欢迎加入知识冒险！', 'success');
          navigate('#/home');
        } catch (error) {
          err.textContent = error.message;
          err.classList.remove('hidden');
          btn.disabled = false;
          btn.textContent = '创建账号，出发！🎈';
        }
      };
    }
  }

  tabs.forEach((tab) => {
    tab.onclick = () => {
      mode = tab.dataset.mode;
      tabs.forEach((t) => t.classList.toggle('active', t === tab));
      title.textContent = mode === 'login' ? '欢迎回来！' : '加入知识冒险';
      sub.textContent = mode === 'login' ? '登录后继续你的知识冒险' : '创建账号，开启你的第一局游戏';
      drawForm();
    };
  });

  pageHost().querySelectorAll('.demo-btn').forEach((btn) => {
    btn.onclick = () => {
      const demo = DEMOS[btn.dataset.demo];
      if (mode !== 'login') {
        tabs[0].click();
      }
      const form = host.querySelector('#form-login');
      if (!form) return;
      form.querySelector('[name="username"]').value = demo.username;
      form.querySelector('[name="password"]').value = demo.password;
      form.querySelector('[name="username"]').focus();
    };
  });

  drawForm();
}

/* =========================================================
   首页
   ========================================================= */
function subjectStyle(subject, extra = '') {
  const s = (store.meta.subjects || {})[subject] || {};
  return `--fc:${s.color || '#4f7cff'};--fc-soft:${s.soft || '#eaf0ff'};${extra}`;
}

async function renderHome() {
  const meta = store.meta;
  const settings = meta.settings || {};
  const savedGrade = Number(localStorage.getItem('brainopoly_grade')) || (store.user ? store.user.grade : 3);
  let grade = meta.grades.includes(savedGrade) ? savedGrade : 3;
  let bots = settings.defaultBots || 2;
  let rounds = settings.defaultRounds || 8;
  let mode = localStorage.getItem('brainopoly_mode') === 'free' ? 'free' : 'rounds';
  const maps = meta.maps || [];
  const savedMapId = Number(localStorage.getItem('brainopoly_map'));
  let mapId = maps.some((m) => m.id === savedMapId) ? savedMapId : maps[0] ? maps[0].id : null;
  const subjects = meta.subjects || {};
  const categoriesMeta = meta.categories || {};
  const savedSubject = localStorage.getItem('brainopoly_subject') || '';
  let subject = subjects[savedSubject] ? savedSubject : '';
  let categoryBySubject = {};
  try {
    categoryBySubject = JSON.parse(localStorage.getItem('brainopoly_categories') || '{}') || {};
  } catch {
    categoryBySubject = {};
  }
  const validCategory = (subj, cat) => Boolean(subj && cat && (categoriesMeta[subj] || []).some((c) => c.key === cat));
  let category = validCategory(subject, categoryBySubject[subject]) ? categoryBySubject[subject] : '';
  const characters = meta.characters || [];
  const savedCharacter = localStorage.getItem('brainopoly_character');
  let character = characters.some((c) => c.id === savedCharacter) ? savedCharacter : characters[0]?.id || null;

  pageHost().innerHTML = `<div class="page"><div class="loading-card"><div class="spinner"></div><span>正在加载冒险大厅…</span></div></div>`;

  let board = null;
  try {
    board = await api.get('/leaderboard?sort=wins');
  } catch {
    board = { leaderboard: [], totals: { players: 0, games: 0, questions: 0, answers: 0 } };
  }

  let activeGame = store.activeGame;
  if (activeGame) {
    try {
      const res = await api.get('/games/active');
      if (res.game) activeGame = res.game;
      else activeGame = null;
      store.activeGame = activeGame;
    } catch {}
  }

  const top = (board.leaderboard || []).slice(0, 5);
  const totals = board.totals || {};
  const activeSubject = activeGame && activeGame.subject ? subjects[activeGame.subject] : null;
  const activeCat =
    activeGame && activeGame.category
      ? (categoriesMeta[activeGame.subject] || []).find((c) => c.key === activeGame.category)
      : null;
  const activeSubjectText = activeSubject
    ? ` · ${activeSubject.icon} ${activeSubject.name}${activeCat ? ` · ${activeCat.icon} ${activeCat.name}` : '专项'}`
    : '';

  pageHost().innerHTML = `
    <div class="page">
      ${meta.announcement ? `<div class="announce"><span>📣</span><span>${escapeHtml(meta.announcement)}</span></div>` : ''}
      ${
        activeGame
          ? `<div class="active-banner">
              <span class="ab-icon">🎮</span>
              <div class="ab-text">
                <b>你有一局冒险正在进行中</b>
                <span>${gradeLabel(activeGame.grade)} · ${activeGame.mapName ? `🗺️ ${escapeHtml(activeGame.mapName)} · ` : ''}${activeGame.mode === 'free' ? '自由模式' : `共 ${activeGame.rounds} 轮`}${activeSubjectText} · 已开局，继续完成它吧！</span>
              </div>
              <button class="btn btn-green" data-role="resume">继续冒险 →</button>
              <button class="btn btn-ghost btn-sm" data-role="abandon">放弃本局</button>
            </div>`
          : ''
      }
      <section class="hero">
        <div class="hero-copy">
          <span class="hero-eyebrow">🎓 小学知识冒险 · 3D 棋盘游戏</span>
          <h1>掷骰子，答题目，<br><em>把知识变成金币！</em></h1>
          <p class="hero-sub">选择你的年级，和聪明的小伙伴一起出发。答对题目才能掷骰子，难度越高积分越多，还能用积分买下知识地盘，成为本局首富！</p>
          <div class="grade-picker" id="grade-picker">
            ${meta.grades
              .map(
                (g) => `<button class="grade-btn ${g === grade ? 'active' : ''}" data-grade="${g}">
                  <b>${g}</b><span>年级</span>
                </button>`
              )
              .join('')}
          </div>
          <div class="start-box">
            <div class="start-option map-option">
              <span>选择地图</span>
              ${
                maps.length
                  ? `<div class="map-select-row">
                      <button type="button" class="map-nav" data-role="map-prev" title="上一张地图">‹</button>
                      <div class="map-scroller" data-role="maps">
                        ${maps
                          .map(
                            (m) => `<button class="map-chip ${m.id === mapId ? 'active' : ''}" data-map="${m.id}" style="--theme:${m.themeColor}">
                              <span class="mc-icon">${m.themeIcon || '🗺️'}</span>
                              <span class="mc-body">
                                <b>${escapeHtml(m.name)}</b>
                                <small>${escapeHtml(m.themeName)} · ${m.size} 步 · ${m.propertyCount} 块地产</small>
                              </span>
                            </button>`
                          )
                          .join('')}
                      </div>
                      <button type="button" class="map-nav" data-role="map-next" title="下一张地图">›</button>
                    </div>
                    <div class="map-hint">共 ${maps.length} 张地图 · 左右滑动或点击箭头挑选，步数越多地图越大</div>`
                  : `<div class="map-empty">暂时没有可用的地图，请管理员先生成一张吧。</div>`
              }
            </div>
            ${
              characters.length
                ? `<div class="start-option char-option">
                    <span>选择角色 <em class="start-hint">6 位 3D 小伙伴</em></span>
                    <div class="character-picker" data-role="characters">
                      ${characters
                        .map(
                          (c) => `<button type="button" class="char-card ${c.id === character ? 'active' : ''}" data-character="${c.id}" style="--cc:${c.color};--cc-soft:${c.color}22" title="${escapeHtml(c.desc || c.name)}">
                            <span class="char-portrait" data-portrait="${c.id}">${c.emoji}</span>
                            <span class="char-name">${escapeHtml(c.name)}</span>
                            <span class="char-check">✓</span>
                          </button>`
                        )
                        .join('')}
                    </div>
                  </div>`
                : ''
            }
            <div class="start-options">
              <div class="start-option subject-option">
                <span>学科范围 <em class="start-hint" data-role="subject-hint">${subject ? '· 只出该学科题目' : '· 全科混合'}</em></span>
                <div class="segmented subject-segmented" data-role="subject">
                  <button class="seg-btn ${subject ? '' : 'active'}" data-value="">综合</button>
                  ${Object.values(subjects)
                    .map(
                      (s) =>
                        `<button class="seg-btn ${subject === s.key ? 'active' : ''}" data-value="${s.key}">${s.icon} ${escapeHtml(s.name)}</button>`
                    )
                    .join('')}
                </div>
              </div>
              <div class="start-option category-option" data-role="category-option" ${subject ? '' : 'hidden'}>
                <span>题目分类 <em class="start-hint" data-role="category-hint"></em></span>
                <div class="segmented category-segmented" data-role="category"></div>
              </div>
              <div class="start-option">
                <span>游戏模式</span>
                <div class="segmented" data-role="mode">
                  <button class="seg-btn ${mode === 'rounds' ? 'active' : ''}" data-value="rounds">回合制</button>
                  <button class="seg-btn ${mode === 'free' ? 'active' : ''}" data-value="free">自由模式</button>
                </div>
              </div>
              <div class="start-option">
                <span>机器人对手</span>
                <div class="segmented" data-role="bots">
                  ${[1, 2, 3]
                    .map((n) => `<button class="seg-btn ${n === bots ? 'active' : ''}" data-value="${n}">${n} 位</button>`)
                    .join('')}
                </div>
              </div>
              <div class="start-option ${mode === 'free' ? 'option-disabled' : ''}" data-role="rounds-option">
                <span>冒险轮数 <em class="start-hint" data-role="rounds-hint">${mode === 'free' ? '· 不设轮数' : ''}</em></span>
                <div class="segmented" data-role="rounds">
                  ${[5, 8, 12]
                    .map((n) => `<button class="seg-btn ${n === rounds ? 'active' : ''}" data-value="${n}">${n} 轮</button>`)
                    .join('')}
                </div>
              </div>
            </div>
            <div class="start-cta">
              <button class="btn btn-primary" data-role="start">开始冒险 🚀</button>
            </div>
          </div>
        </div>
        <div class="hero-art">
          <div class="art-ring"></div>
          <div class="art-ring inner"></div>
          <div class="float-card c1">🔢</div>
          <div class="float-card c2">📖</div>
          <div class="float-card c3">🔤</div>
          <div class="float-card c4">🔬</div>
          <div class="art-badge">✅ 答对了！+45 分</div>
          <div class="art-badge blue">🏠 买下「几何城堡」</div>
          <div class="float-dice">🎲</div>
          <div class="art-score">🏆 目标：成为知识首富</div>
        </div>
      </section>

      <div class="stat-strip">
        <div class="stat-item"><span class="si-icon">👦</span><div><b>${formatNumber(totals.players || 0)}</b><span>注册小玩家</span></div></div>
        <div class="stat-item"><span class="si-icon" style="background:#eaf0ff">🎮</span><div><b>${formatNumber(totals.games || 0)}</b><span>完成的对局</span></div></div>
        <div class="stat-item"><span class="si-icon" style="background:#e8fbf3">📚</span><div><b>${formatNumber(totals.questions || 0)}</b><span>题库题目</span></div></div>
        <div class="stat-item"><span class="si-icon" style="background:#fff6d8">✏️</span><div><b>${formatNumber(totals.answers || 0)}</b><span>累计答题</span></div></div>
      </div>

      <div class="features">
        ${Object.values(subjects)
          .map(
            (s) => `<div class="feature-card" style="${subjectStyle(s.key)}">
              <div class="feature-icon">${s.icon}</div>
              <h3>${s.name}</h3>
              <p>${SUBJECT_TIPS[s.key] || s.desc || ''}</p>
              <span class="fc-count">答对赚积分</span>
            </div>`
          )
          .join('')}
      </div>

      <div class="home-grid">
        <div class="section-card">
          <div class="section-head">
            <div><h2>🏆 本周知识之星</h2><p>胜场越多，排名越靠前</p></div>
            <a class="btn btn-ghost btn-sm" href="#/rank">查看完整榜单</a>
          </div>
          ${
            top.length
              ? `<div class="podium-mini">
                  ${top
                    .map(
                      (p, i) => `<div class="podium-row p${i + 1}">
                        <span class="pr-rank">${i < 3 ? RANK_MEDALS[i] : i + 1}</span>
                        <span class="avatar">${escapeHtml(p.avatar)}</span>
                        <div class="pr-info"><b>${escapeHtml(p.display_name)}</b><span>${gradeLabel(p.grade)} · ${p.games_played} 局 · 胜率 ${p.win_rate == null ? 0 : p.win_rate}%</span></div>
                        <span class="pr-score">${p.wins} 胜</span>
                      </div>`
                    )
                    .join('')}
                </div>`
              : emptyState('🌱', '榜单正在发芽', '完成第一局游戏，就能出现在这里啦！')
          }
        </div>
        <div class="section-card">
          <div class="section-head">
            <div><h2>🧭 冒险指南</h2><p>四步成为知识首富</p></div>
          </div>
          <div class="how-list">
            <div class="how-item"><span class="how-num">1</span><div><b>答对题目</b><span data-role="guide-text">每回合会随机出现一道${gradeLabel(grade)}题目，答对才能掷骰子。</span></div></div>
            <div class="how-item"><span class="how-num">2</span><div><b>掷骰子前进</b><span>根据点数在棋盘上移动，经过起点还能领取 20 积分奖励。</span></div></div>
            <div class="how-item"><span class="how-num">3</span><div><b>买地升级收租</b><span>用积分买下知识地产，回到自己的地盘还能升级，等级越高租金越高。</span></div></div>
            <div class="how-item"><span class="how-num">4</span><div><b data-role="guide-title">${mode === 'free' ? '坚持到最后' : '结算排名'}</b><span data-role="guide-desc">${mode === 'free' ? '自由模式不设轮数，让其他玩家全部破产，你就是最后的赢家！' : `${rounds} 轮后按总资产（积分 + 地产价值）排名，冲击第一名！`}</span></div></div>
          </div>
        </div>
      </div>
    </div>`;

  const picker = pageHost().querySelector('#grade-picker');
  const categoryOption = pageHost().querySelector('[data-role="category-option"]');
  const categoryHint = pageHost().querySelector('[data-role="category-hint"]');
  const categoryWrap = pageHost().querySelector('.segmented[data-role="category"]');
  const categoryList = (subj) => (subj ? categoriesMeta[subj] || [] : []);
  const categoryTotal = (subj) => categoryList(subj).reduce((n, c) => n + (c.count || 0), 0);
  const guideText = () => {
    const subj = subject ? subjects[subject] : null;
    if (!subj) return `每回合会随机出现一道${gradeLabel(grade)}题目，答对才能掷骰子。`;
    const cat = category ? categoryList(subject).find((c) => c.key === category) : null;
    return `每回合会随机出现一道${gradeLabel(grade)}${subj.name}${cat ? `·${cat.name}` : ''}题，答对才能掷骰子。`;
  };
  const refreshGuide = () => {
    const guide = pageHost().querySelector('[data-role="guide-text"]');
    if (guide) guide.textContent = guideText();
  };
  const categoryHintText = () => {
    const cat = category ? categoryList(subject).find((c) => c.key === category) : null;
    return cat ? `· 只出「${cat.name}」题` : `· 该学科 ${categoryTotal(subject)} 题随机`;
  };
  const renderCategories = () => {
    if (!categoryOption || !categoryWrap) return;
    if (!subject) {
      category = '';
      categoryOption.hidden = true;
      return;
    }
    const list = categoryList(subject);
    if (category && !list.some((c) => c.key === category)) category = '';
    categoryOption.hidden = false;
    categoryWrap.innerHTML = [
      `<button class="seg-btn ${category ? '' : 'active'}" data-value="">全部<em>${categoryTotal(subject)}题</em></button>`,
      ...list.map(
        (c) =>
          `<button class="seg-btn ${category === c.key ? 'active' : ''}" data-value="${c.key}" ${c.count ? '' : 'disabled'}>${c.icon} ${escapeHtml(c.name)}<em>${c.count || 0}题</em></button>`
      ),
    ].join('');
    if (categoryHint) categoryHint.textContent = categoryHintText();
    categoryWrap.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.onclick = () => {
        if (btn.disabled) return;
        category = btn.dataset.value;
        if (category) categoryBySubject[subject] = category;
        else delete categoryBySubject[subject];
        localStorage.setItem('brainopoly_categories', JSON.stringify(categoryBySubject));
        categoryWrap.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        if (categoryHint) categoryHint.textContent = categoryHintText();
        refreshGuide();
        sfx.click();
      };
    });
  };
  renderCategories();
  picker.querySelectorAll('.grade-btn').forEach((btn) => {
    btn.onclick = () => {
      grade = Number(btn.dataset.grade);
      localStorage.setItem('brainopoly_grade', String(grade));
      picker.querySelectorAll('.grade-btn').forEach((b) => b.classList.toggle('active', b === btn));
      sfx.click();
      refreshGuide();
    };
  });

  pageHost().querySelectorAll('.segmented[data-role="subject"] .seg-btn').forEach((btn) => {
    btn.onclick = () => {
      subject = btn.dataset.value;
      localStorage.setItem('brainopoly_subject', subject);
      btn.parentElement.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      category = validCategory(subject, categoryBySubject[subject]) ? categoryBySubject[subject] : '';
      renderCategories();
      const hint = pageHost().querySelector('[data-role="subject-hint"]');
      if (hint) hint.textContent = subject ? '· 只出该学科题目' : '· 全科混合';
      refreshGuide();
      sfx.click();
    };
  });

  pageHost().querySelectorAll('.map-chip[data-map]').forEach((btn) => {
    btn.onclick = () => {
      mapId = Number(btn.dataset.map);
      localStorage.setItem('brainopoly_map', String(mapId));
      btn.parentElement.querySelectorAll('.map-chip').forEach((b) => b.classList.toggle('active', b === btn));
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      sfx.click();
    };
  });
  const scroller = pageHost().querySelector('.map-scroller');
  const scrollMaps = (dir) => {
    if (!scroller) return;
    scroller.scrollBy({ left: dir * Math.max(190, scroller.clientWidth * 0.72), behavior: 'smooth' });
    sfx.click();
  };
  const prevBtn = pageHost().querySelector('[data-role="map-prev"]');
  if (prevBtn) prevBtn.onclick = () => scrollMaps(-1);
  const nextBtn = pageHost().querySelector('[data-role="map-next"]');
  if (nextBtn) nextBtn.onclick = () => scrollMaps(1);

  pageHost().querySelectorAll('.char-card[data-character]').forEach((btn) => {
    btn.onclick = () => {
      character = btn.dataset.character;
      localStorage.setItem('brainopoly_character', character);
      pageHost().querySelectorAll('.char-card').forEach((b) => b.classList.toggle('active', b === btn));
      sfx.click();
    };
  });

  // 用同一套 3D 模型渲染角色卡头像，失败时保留 emoji
  if (characters.length) {
    import('./characterPreview.js')
      .then((mod) => mod.loadCharacterPortraits(characters))
      .then((urls) => {
        for (const [id, url] of Object.entries(urls)) {
          const el = pageHost().querySelector(`[data-portrait="${id}"]`);
          if (el && el.isConnected) el.innerHTML = `<img src="${url}" alt="">`;
        }
      })
      .catch(() => {});
  }

  const guideTitle = pageHost().querySelector('[data-role="guide-title"]');
  const guideDesc = pageHost().querySelector('[data-role="guide-desc"]');
  const roundsOption = pageHost().querySelector('[data-role="rounds-option"]');
  const roundsHint = pageHost().querySelector('[data-role="rounds-hint"]');
  const applyMode = (next) => {
    mode = next === 'free' ? 'free' : 'rounds';
    localStorage.setItem('brainopoly_mode', mode);
    pageHost()
      .querySelectorAll('.segmented[data-role="mode"] .seg-btn')
      .forEach((b) => b.classList.toggle('active', b.dataset.value === mode));
    if (roundsOption) roundsOption.classList.toggle('option-disabled', mode === 'free');
    if (roundsHint) roundsHint.textContent = mode === 'free' ? '· 不设轮数' : '';
    if (guideTitle) guideTitle.textContent = mode === 'free' ? '坚持到最后' : '结算排名';
    if (guideDesc)
      guideDesc.textContent =
        mode === 'free'
          ? '自由模式不设轮数，让其他玩家全部破产，你就是最后的赢家！'
          : `${rounds} 轮后按总资产（积分 + 地产价值）排名，冲击第一名！`;
  };
  pageHost().querySelectorAll('.segmented[data-role="mode"] .seg-btn').forEach((btn) => {
    btn.onclick = () => {
      applyMode(btn.dataset.value);
      sfx.click();
    };
  });

  pageHost().querySelectorAll('.segmented[data-role="bots"] .seg-btn').forEach((btn) => {
    btn.onclick = () => {
      bots = Number(btn.dataset.value);
      btn.parentElement.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      sfx.click();
    };
  });
  pageHost().querySelectorAll('.segmented[data-role="rounds"] .seg-btn').forEach((btn) => {
    btn.onclick = () => {
      if (mode === 'free') return;
      rounds = Number(btn.dataset.value);
      btn.parentElement.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      if (guideDesc) guideDesc.textContent = `${rounds} 轮后按总资产（积分 + 地产价值）排名，冲击第一名！`;
      sfx.click();
    };
  });

  const startBtn = pageHost().querySelector('[data-role="start"]');
  startBtn.onclick = async () => {
    if (activeGame) {
      const ok = await confirmDialog({
        title: '开始新的冒险？',
        message: '你还有一局未完成的游戏，开始新游戏会放弃它（本局不计入战绩）。',
        confirmText: '开始新游戏',
        icon: '🎲',
      });
      if (!ok) return;
    }
    startBtn.disabled = true;
    startBtn.textContent = '正在搭建棋盘…';
    try {
      const res = await api.post('/games', {
        grade,
        subject: subject || undefined,
        category: subject && category ? category : undefined,
        bots,
        mode,
        rounds: mode === 'free' ? undefined : rounds,
        mapId,
        character,
      });
      store.activeGame = res.game;
      navigate('#/game');
    } catch (e) {
      toast(e.message, 'error');
      startBtn.disabled = false;
      startBtn.textContent = '开始冒险 🚀';
    }
  };

  const resumeBtn = pageHost().querySelector('[data-role="resume"]');
  if (resumeBtn) resumeBtn.onclick = () => navigate('#/game');
  const abandonBtn = pageHost().querySelector('[data-role="abandon"]');
  if (abandonBtn)
    abandonBtn.onclick = async () => {
      const ok = await confirmDialog({
        title: '放弃这局冒险？',
        message: '当前进度会被清除，本局不会计入战绩。',
        confirmText: '放弃',
        danger: true,
        icon: '🗑️',
      });
      if (!ok) return;
      try {
        await api.post(`/games/${activeGame.id}/quit`);
        store.activeGame = null;
        toast('已放弃本局游戏', 'info');
        route();
      } catch (e) {
        toast(e.message, 'error');
      }
    };
}

function formatNumber(n) {
  return Number(n || 0).toLocaleString('zh-CN');
}

/* =========================================================
   排行榜
   ========================================================= */
async function renderRank() {
  pageHost().innerHTML = `
    <div class="page">
      <div class="page-head">
        <div><h1 class="page-title">🏆 知识排行榜</h1><p class="page-sub">看看谁是答题最厉害的小博士</p></div>
      </div>
      <div class="rank-hero">
        <div class="rank-toolbar">
          <div class="tabs" id="rank-tabs">
            <button class="tab active" data-sort="wins">胜场榜</button>
            <button class="tab" data-sort="score">高分榜</button>
            <button class="tab" data-sort="accuracy">正确率榜</button>
          </div>
          <div class="rank-summary" id="rank-summary"></div>
        </div>
        <div id="rank-body"><div class="loading-card"><div class="spinner"></div><span>正在计算排名…</span></div></div>
      </div>
    </div>`;

  const body = pageHost().querySelector('#rank-body');
  const summary = pageHost().querySelector('#rank-summary');
  let sort = 'wins';

  async function load() {
    body.innerHTML = `<div class="loading-card"><div class="spinner"></div><span>正在计算排名…</span></div>`;
    try {
      const res = await api.get(`/leaderboard?sort=${sort}`);
      const rows = res.leaderboard || [];
      summary.innerHTML = `共 <b>${res.totals.games}</b> 局对战 · <b>${res.totals.answers}</b> 次答题${
        res.me ? ` · 我的排名 <b>#${res.me}</b>` : ''
      }`;
      if (!rows.length) {
        body.innerHTML = emptyState('🌱', '还没有人上榜', '完成一局游戏，就能出现在排行榜里！', '<a class="btn btn-primary" href="#/home">开始第一局</a>');
        return;
      }
      const podium = rows.slice(0, 3);
      const rest = rows.slice(3);
      const metric = sort === 'score' ? (p) => `${p.best_score} 分` : sort === 'accuracy' ? (p) => `${p.accuracy || 0}%` : (p) => `${p.wins} 胜`;
      const metricLabel = sort === 'score' ? '最高分' : sort === 'accuracy' ? '正确率' : '胜场';
      body.innerHTML = `
        <div class="podium">
          ${podium
            .map(
              (p, i) => `<div class="podium-card p${i + 1}">
                <span class="podium-crown">${i === 0 ? '👑' : i === 1 ? '🥈' : '🥉'}</span>
                <span class="avatar">${escapeHtml(p.avatar)}</span>
                <div class="podium-name">${escapeHtml(p.display_name)}</div>
                <div class="podium-grade">${gradeLabel(p.grade)}</div>
                <div class="podium-wins">${metric(p)} <span>${metricLabel}</span></div>
              </div>`
            )
            .join('')}
        </div>
        ${
          rest.length
            ? `<div class="table-wrap" style="margin-top:20px">
                <table class="data-table">
                  <thead><tr><th>名次</th><th>玩家</th><th>年级</th><th>胜场</th><th>对局</th><th>胜率</th><th>最高分</th><th>正确率</th></tr></thead>
                  <tbody>
                    ${rest
                      .map(
                        (p) => `<tr data-user-id="${p.id}" class="${store.user && p.id === store.user.id ? 'me-row' : ''}">
                          <td><b>#${p.rank}</b></td>
                          <td><div style="display:flex;align-items:center;gap:8px"><span class="avatar" style="width:32px;height:32px;border-radius:10px;font-size:18px">${escapeHtml(
                            p.avatar
                          )}</span><b>${escapeHtml(p.display_name)}</b></div></td>
                          <td>${gradeLabel(p.grade)}</td>
                          <td><b>${p.wins}</b></td>
                          <td>${p.games_played}</td>
                          <td>${p.win_rate == null ? '—' : p.win_rate + '%'}</td>
                          <td>${p.best_score}</td>
                          <td>${p.accuracy == null ? '—' : p.accuracy + '%'}</td>
                        </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : ''
        }`;
      if (res.me) {
        const meRow = body.querySelector(`.data-table tbody tr[data-user-id="${store.user.id}"]`);
        if (meRow) meRow.scrollIntoView({ block: 'nearest' });
      }
    } catch (e) {
      body.innerHTML = `<div class="page-error">加载排行榜失败：${escapeHtml(e.message)}</div>`;
    }
  }

  pageHost().querySelectorAll('#rank-tabs .tab').forEach((tab) => {
    tab.onclick = () => {
      sort = tab.dataset.sort;
      pageHost().querySelectorAll('#rank-tabs .tab').forEach((t) => t.classList.toggle('active', t === tab));
      sfx.click();
      load();
    };
  });

  await load();
}

/* =========================================================
   战绩
   ========================================================= */
async function renderHistory() {
  pageHost().innerHTML = `
    <div class="page page-narrow">
      <div class="page-head">
        <div><h1 class="page-title">📜 我的战绩</h1><p class="page-sub">每一局冒险，都是成长的脚印</p></div>
        <a class="btn btn-primary" href="#/home">再玩一局 🎲</a>
      </div>
      <div id="history-body"><div class="loading-card"><div class="spinner"></div><span>正在翻找冒险记录…</span></div></div>
    </div>`;

  const body = pageHost().querySelector('#history-body');
  let games = [];
  try {
    const res = await api.get('/games/history?limit=50');
    games = res.games || [];
  } catch (e) {
    body.innerHTML = `<div class="page-error">加载战绩失败：${escapeHtml(e.message)}</div>`;
    return;
  }

  if (!games.length) {
    body.innerHTML = emptyState('🗺️', '还没有冒险记录', '完成一局知识大富翁，这里就会留下你的足迹。', '<a class="btn btn-primary" href="#/home">开启第一局</a>');
    return;
  }

  const wins = games.filter((g) => g.rank === 1).length;
  const best = Math.max(...games.map((g) => g.finalScore || 0));
  const totalRounds = games.length;

  body.innerHTML = `
    <div class="stat-strip" style="grid-template-columns:repeat(3,1fr)">
      <div class="stat-item"><span class="si-icon">🎮</span><div><b>${totalRounds}</b><span>完成对局</span></div></div>
      <div class="stat-item"><span class="si-icon" style="background:#fff6d8">🏆</span><div><b>${wins}</b><span>第一名次数</span></div></div>
      <div class="stat-item"><span class="si-icon" style="background:#eaf0ff">⭐</span><div><b>${best}</b><span>最高总资产</span></div></div>
    </div>
    <div class="history-list">
      ${games
        .map(
          (g) => `<div class="history-card" data-game="${g.id}">
            <div class="history-rank ${g.rank <= 3 ? 'r' + g.rank : ''}">${g.rank === 1 ? '🥇' : g.rank === 2 ? '🥈' : g.rank === 3 ? '🥉' : '#' + g.rank}</div>
            <div class="history-main">
              <b>${gradeLabel(g.grade)} · ${g.mode === 'free' ? '自由模式' : `${g.rounds} 轮`} · 知识冒险</b>
              <div class="history-meta">
                <span>${formatDate(g.finishedAt)}</span>
                ${g.mapName ? `<span class="chip gray">🗺️ ${escapeHtml(g.mapName)}${g.mapSize && !String(g.mapName).includes('步') ? ` · ${g.mapSize} 步` : ''}</span>` : ''}
                <span class="chip ${g.rank === 1 ? 'yellow' : 'gray'}">第 ${g.rank} 名</span>
                ${g.summary && g.summary.players ? `<span>${g.summary.players.length} 位玩家</span>` : ''}
              </div>
            </div>
            <div class="history-score"><b>${g.finalScore}</b><span>总资产</span></div>
            <span class="history-arrow">›</span>
          </div>`
        )
        .join('')}
    </div>`;

  body.querySelectorAll('.history-card').forEach((card) => {
    card.onclick = async () => {
      const id = card.dataset.game;
      const game = games.find((g) => String(g.id) === String(id));
      try {
        const res = await api.get(`/games/${id}/summary`);
        showHistorySummary(res, game);
      } catch (e) {
        toast(e.message, 'error');
      }
    };
  });
}

function showHistorySummary(data, game) {
  const summary = data.summary;
  const players = (summary && summary.players) || [];
  const me = store.user;
  openModal(
    `<div class="modal-head">
      <div><h3>${gradeLabel(data.grade)} · 冒险结算</h3><p>${formatDate(data.finishedAt)} · ${
        data.mode === 'free' || (summary && summary.mode === 'free') ? '自由模式' : `${data.rounds} 轮`
      }${
        data.mapName ? ` · 🗺️ ${escapeHtml(data.mapName)}` : ''
      }</p></div>
      <button class="modal-close" data-close>✕</button>
    </div>
    ${
      players.length
        ? `<div class="result-summary">
            ${players
              .map(
                (p) => `<div class="result-row ${!p.isBot ? 'me' : ''} ${p.bankrupt ? 'bankrupt' : ''}">
                  <span class="rank">${p.rank}</span>
                  <span class="avatar">${escapeHtml(p.avatar)}</span>
                  <span class="rr-name">${escapeHtml(p.name)}${p.isBot ? '' : '（你）'}${p.bankrupt ? '<em class="rr-bankrupt">破产</em>' : ''}</span>
                  <span class="rr-total">${p.total} <span>${p.bankrupt ? '已破产出局' : '资产'}</span></span>
                </div>`
              )
              .join('')}
          </div>`
        : '<p class="muted">这局没有保存结算数据。</p>'
    }
    ${
      players.find((p) => !p.isBot)
        ? `<div class="stat-strip" style="grid-template-columns:repeat(3,1fr);margin-top:16px">
            <div class="stat-item"><span class="si-icon">💰</span><div><b>${players.find((p) => !p.isBot).points}</b><span>剩余积分</span></div></div>
            <div class="stat-item"><span class="si-icon" style="background:#eaf0ff">🏠</span><div><b>${players.find((p) => !p.isBot).lands.length}</b><span>拥有地产</span></div></div>
            <div class="stat-item"><span class="si-icon" style="background:#e8fbf3">✅</span><div><b>${players.find((p) => !p.isBot).correct}/${players.find((p) => !p.isBot).answered}</b><span>答对题数</span></div></div>
          </div>`
        : ''
    }
    <div class="modal-actions"><button class="btn btn-primary" data-close>知道啦</button></div>`,
    { wide: true }
  );
  document.querySelectorAll('[data-close]').forEach((btn) => (btn.onclick = () => closeModal()));
}

/* =========================================================
   个人资料
   ========================================================= */
async function renderProfile() {
  if (!store.user) {
    try {
      await store.loadMe();
    } catch {
      navigate('#/login');
      return;
    }
  }
  const u = store.user;
  let avatar = u.avatar;
  let grade = u.grade;
  const avatars = store.meta.avatars || ['🦊'];
  const stats = u;

  pageHost().innerHTML = `
    <div class="page page-narrow">
      <div class="page-head">
        <div><h1 class="page-title">👤 个人资料</h1><p class="page-sub">打造属于你的小博士形象</p></div>
      </div>
      <div class="profile-grid">
        <div class="profile-card">
          <div class="profile-hero">
            <span class="avatar" id="profile-avatar">${escapeHtml(avatar)}</span>
            <h2>${escapeHtml(u.display_name)}</h2>
            <p>@${escapeHtml(u.username)} · ${gradeLabel(u.grade)}</p>
          </div>
          <div class="profile-stats">
            <div class="profile-stat"><b>${stats.games_played}</b><span>对局</span></div>
            <div class="profile-stat"><b>${stats.wins}</b><span>胜场</span></div>
            <div class="profile-stat"><b>${stats.best_score}</b><span>最高分</span></div>
            <div class="profile-stat"><b>${stats.total_score}</b><span>累计资产</span></div>
            <div class="profile-stat"><b>${stats.total_answers ? Math.round((stats.correct_answers / stats.total_answers) * 1000) / 10 : 0}%</b><span>正确率</span></div>
            <div class="profile-stat"><b>${stats.correct_answers}</b><span>答对题数</span></div>
          </div>
        </div>
        <div class="profile-card">
          <form class="profile-form" id="profile-form">
            <h3>修改资料</h3>
            <div class="field"><label>昵称</label><input class="input" name="displayName" maxlength="12" value="${escapeHtml(
              u.display_name
            )}" required></div>
            <div class="field">
              <label>年级</label>
              <div class="grade-picker" id="profile-grades" style="margin:0">
                ${store.meta.grades
                  .map(
                    (g) => `<button type="button" class="grade-btn ${g === grade ? 'active' : ''}" data-grade="${g}" style="width:56px">
                      <b>${g}</b><span>年级</span>
                    </button>`
                  )
                  .join('')}
              </div>
            </div>
            <div class="field">
              <label>头像</label>
              <div class="avatar-picker" id="profile-avatars">
                ${avatars
                  .map(
                    (a) =>
                      `<button type="button" class="avatar-choice ${a === avatar ? 'active' : ''}" data-avatar="${a}">${a}</button>`
                  )
                  .join('')}
              </div>
            </div>
            <button class="btn btn-primary" type="submit">保存资料</button>
          </form>
          <div class="form-sep" style="margin:20px 0"></div>
          <form class="profile-form" id="password-form">
            <h3>修改密码</h3>
            <div class="field-row">
              <div class="field"><label>原密码</label><input class="input" type="password" name="oldPassword" autocomplete="current-password" required></div>
              <div class="field"><label>新密码</label><input class="input" type="password" name="newPassword" autocomplete="new-password" minlength="6" required></div>
            </div>
            <button class="btn btn-ghost" type="submit">更新密码</button>
          </form>
        </div>
      </div>
    </div>`;

  pageHost().querySelectorAll('#profile-grades .grade-btn').forEach((btn) => {
    btn.onclick = () => {
      grade = Number(btn.dataset.grade);
      pageHost().querySelectorAll('#profile-grades .grade-btn').forEach((b) => b.classList.toggle('active', b === btn));
      sfx.click();
    };
  });
  pageHost().querySelectorAll('#profile-avatars .avatar-choice').forEach((btn) => {
    btn.onclick = () => {
      avatar = btn.dataset.avatar;
      pageHost().querySelectorAll('#profile-avatars .avatar-choice').forEach((b) => b.classList.toggle('active', b === btn));
      pageHost().querySelector('#profile-avatar').textContent = avatar;
      sfx.click();
    };
  });

  const form = pageHost().querySelector('#profile-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const displayName = String(new FormData(form).get('displayName') || '').trim();
    if (!displayName) return toast('昵称不能为空', 'error');
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      const res = await api.put('/auth/profile', { displayName, avatar, grade });
      store.setUser({ ...store.user, ...res.user });
      toast('资料已保存', 'success');
      renderHeader('/profile');
      renderProfile();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  };

  const pwForm = pageHost().querySelector('#password-form');
  pwForm.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(pwForm);
    const btn = pwForm.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await api.post('/auth/password', {
        oldPassword: String(fd.get('oldPassword') || ''),
        newPassword: String(fd.get('newPassword') || ''),
      });
      toast('密码已更新，请牢记新密码', 'success');
      pwForm.reset();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  };
}

/* 启动 */
boot();
