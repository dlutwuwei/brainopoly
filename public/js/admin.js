import { api, escapeHtml, gradeLabel, difficultyLabel, formatDate, downloadJson } from './api.js';
import { store } from './store.js';
import { toast, openModal, closeModal, confirmDialog, loadingCard, emptyState } from './ui.js';
import { sfx } from './sfx.js';

let hostEl = null;
let activeTab = 'overview';
let questionState = { page: 1, grade: '', subject: '', difficulty: '', category: '', type: '', q: '', pageSize: 10 };
let usersQuery = '';
let mapSizeFilter = 0;
let eventState = { type: '', theme: '' };

const MAP_STEP_FILTERS = [
  { key: 0, label: '全部', test: () => true },
  { key: 1, label: '≤ 60 步', test: (m) => m.size <= 60 },
  { key: 2, label: '61–120 步', test: (m) => m.size > 60 && m.size <= 120 },
  { key: 3, label: '> 120 步', test: (m) => m.size > 120 },
];

const SUBJECT_KEYS = ['math', 'chinese', 'english', 'science'];

export async function renderAdmin(host) {
  hostEl = host;
  activeTab = 'overview';
  questionState = { page: 1, grade: '', subject: '', difficulty: '', category: '', type: '', q: '', pageSize: 10 };
  usersQuery = '';
  mapSizeFilter = 0;
  eventState = { type: '', theme: '' };
  host.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div><h1 class="page-title">🛠️ 管理后台</h1><p class="page-sub">管理题库、游戏规则和玩家数据</p></div>
        <a class="btn btn-ghost" href="#/home">← 返回游戏</a>
      </div>
      <div class="admin-layout">
        <aside class="admin-side">
          <div class="as-title">管理菜单</div>
          <button class="admin-tab active" data-tab="overview"><span class="at-icon">📊</span> 数据概览</button>
          <button class="admin-tab" data-tab="questions"><span class="at-icon">📚</span> 题库管理</button>
          <button class="admin-tab" data-tab="maps"><span class="at-icon">🗺️</span> 地图管理</button>
          <button class="admin-tab" data-tab="events"><span class="at-icon">🎲</span> 事件管理</button>
          <button class="admin-tab" data-tab="settings"><span class="at-icon">⚙️</span> 游戏设置</button>
          <button class="admin-tab" data-tab="users"><span class="at-icon">👥</span> 用户管理</button>
          <button class="admin-tab" data-tab="games"><span class="at-icon">🎮</span> 对局记录</button>
        </aside>
        <main class="admin-content" id="admin-content">
          <div class="loading-card"><div class="spinner"></div><span>正在加载后台数据…</span></div>
        </main>
      </div>
    </div>`;

  host.querySelectorAll('.admin-tab').forEach((tab) => {
    tab.onclick = () => {
      activeTab = tab.dataset.tab;
      host.querySelectorAll('.admin-tab').forEach((t) => t.classList.toggle('active', t === tab));
      sfx.click();
      loadTab();
    };
  });

  await loadTab();
}

export function destroyAdmin() {
  hostEl = null;
}

function contentEl() {
  return hostEl ? hostEl.querySelector('#admin-content') : null;
}

async function loadTab() {
  const content = contentEl();
  if (!content) return;
  content.innerHTML = loadingCard('正在加载…');
  if (activeTab === 'overview') await renderOverview(content);
  else if (activeTab === 'questions') await renderQuestions(content);
  else if (activeTab === 'maps') await renderMaps(content);
  else if (activeTab === 'events') await renderEvents(content);
  else if (activeTab === 'settings') await renderSettings(content);
  else if (activeTab === 'users') await renderUsers(content);
  else if (activeTab === 'games') await renderGames(content);
}

function subjectName(key) {
  return ((store.meta.subjects || {})[key] || {}).name || key;
}
function subjectIcon(key) {
  return ((store.meta.subjects || {})[key] || {}).icon || '❓';
}
function subjectColor(key) {
  return ((store.meta.subjects || {})[key] || {}).color || '#8a849e';
}
function categoryList(subject) {
  return (store.meta.categories || {})[subject] || [];
}
function categoryName(subject, key) {
  const found = categoryList(subject).find((c) => c.key === key);
  return found ? `${found.icon} ${found.name}` : '';
}
function typeName(key) {
  const types = store.meta.questionTypes || {};
  return (types[key || 'choice'] || {}).name || (key === 'judge' ? '判断题' : '单选题');
}
function statusBadge(status) {
  if (status === 'finished') return '<span class="badge badge-green">已结束</span>';
  if (status === 'playing') return '<span class="badge badge-blue">进行中</span>';
  return '<span class="badge">已放弃</span>';
}
function diffBadge(d) {
  const cls = d === 1 ? 'badge-green' : d === 2 ? 'badge-blue' : 'badge-purple';
  return `<span class="badge ${cls}">${difficultyLabel(d)}</span>`;
}

/* =========================================================
   数据概览
   ========================================================= */
async function renderOverview(content) {
  let data;
  try {
    data = await api.get('/admin/overview');
  } catch (e) {
    content.innerHTML = `<div class="page-error">加载失败：${escapeHtml(e.message)}</div>`;
    return;
  }
  const byGrade = data.byGrade || [];
  const maxGrade = Math.max(1, ...byGrade.map((g) => g.count));
  const bySubject = data.bySubject || [];
  const maxSubject = Math.max(1, ...bySubject.map((s) => s.count));

  content.innerHTML = `
    <div class="admin-head"><div><h2>数据概览</h2><p>掌握知识大富翁的实时运营情况</p></div></div>
    <div class="stat-grid">
      <div class="stat-card"><span class="stat-icon">👦</span><div><div class="stat-value">${data.userCount}</div><div class="stat-label">注册玩家</div></div></div>
      <div class="stat-card"><span class="stat-icon" style="background:#e8fbf3">📚</span><div><div class="stat-value">${data.questionCount}</div><div class="stat-label">题库总数（上线 ${data.activeQuestions}）</div></div></div>
      <div class="stat-card"><span class="stat-icon" style="background:#eaf0ff">🎮</span><div><div class="stat-value">${data.finishedGames}</div><div class="stat-label">完成对局</div></div></div>
      <div class="stat-card"><span class="stat-icon" style="background:#fff6d8">✅</span><div><div class="stat-value">${data.accuracy}%</div><div class="stat-label">整体正确率（${data.answers} 次答题）</div></div></div>
    </div>
    <div class="admin-two">
      <div class="chart-card">
        <h3>📈 各年级题目数量</h3>
        <div class="bar-list">
          ${byGrade
            .map(
              (g) => `<div class="bar-item">
                <span>${gradeLabel(g.grade)}</span>
                <div class="bar-track"><div class="bar-fill" style="width:${(g.count / maxGrade) * 100}%;--bc:${['#4f7cff', '#22c98b', '#ff7a59', '#a06bff', '#ffc93c', '#ff8fb1'][g.grade - 1]}"></div></div>
                <span class="bar-value">${g.count} 题</span>
              </div>`
            )
            .join('') || '<p class="muted">暂无题目</p>'}
        </div>
      </div>
      <div class="chart-card">
        <h3>🎯 各学科题目与正确率</h3>
        <div class="bar-list">
          ${bySubject
            .map((s) => {
              const rate = s.answered ? Math.round((s.correct / s.answered) * 1000) / 10 : 0;
              return `<div class="bar-item">
                <span>${subjectIcon(s.subject)} ${subjectName(s.subject)}</span>
                <div class="bar-track"><div class="bar-fill" style="width:${(s.count / maxSubject) * 100}%;--bc:${subjectColor(s.subject)}"></div></div>
                <span class="bar-value">${s.count} 题 · ${rate}%</span>
              </div>`;
            })
            .join('') || '<p class="muted">暂无题目</p>'}
        </div>
      </div>
    </div>
    <div class="panel-box" style="margin-top:16px">
      <div class="section-head"><div><h2>最近对局</h2><p>最新 10 局游戏记录</p></div><button class="btn btn-ghost btn-sm" data-role="refresh">刷新</button></div>
      ${
        data.recentGames && data.recentGames.length
          ? `<div class="table-wrap"><table class="data-table">
              <thead><tr><th>ID</th><th>玩家</th><th>年级</th><th>地图</th><th>状态</th><th>总资产</th><th>排名</th><th>开始时间</th></tr></thead>
              <tbody>${data.recentGames
                .map(
                  (g) => `<tr>
                    <td>#${g.id}</td>
                    <td><div style="display:flex;align-items:center;gap:8px"><span class="avatar" style="width:30px;height:30px;border-radius:9px;font-size:17px">${escapeHtml(
                      g.avatar
                    )}</span>${escapeHtml(g.display_name)}</div></td>
                    <td>${gradeLabel(g.grade)}</td>
                    <td class="tiny">${g.map_name ? escapeHtml(g.map_name) : '—'}</td>
                    <td>${statusBadge(g.status)}</td>
                    <td><b>${g.final_score}</b></td>
                    <td>${g.rank ? '第 ' + g.rank + ' 名' : '—'}</td>
                    <td class="tiny muted">${formatDate(g.created_at)}</td>
                  </tr>`
                )
                .join('')}</tbody>
            </table></div>`
          : '<p class="muted">还没有对局记录</p>'
      }
    </div>`;
  content.querySelector('[data-role="refresh"]').onclick = () => loadTab();
}

/* =========================================================
   题库管理
   ========================================================= */
async function renderQuestions(content) {
  content.innerHTML = `
    <div class="admin-head">
      <div><h2>题库管理</h2><p>新增、编辑、导入导出所有年级的题目</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-primary" data-role="new">＋ 新增题目</button>
        <button class="btn btn-ghost" data-role="import">📥 批量导入</button>
        <button class="btn btn-ghost" data-role="export">📤 导出题库</button>
      </div>
    </div>
    <div class="admin-toolbar">
      <div class="filters">
        <select class="select" id="f-grade"><option value="">全部年级</option>${store.meta.grades
          .map((g) => `<option value="${g}">${gradeLabel(g)}</option>`)
          .join('')}</select>
        <select class="select" id="f-subject"><option value="">全部学科</option>${Object.keys(store.meta.subjects)
          .map((k) => `<option value="${k}">${subjectName(k)}</option>`)
          .join('')}</select>
        <select class="select" id="f-difficulty"><option value="">全部难度</option><option value="1">简单</option><option value="2">中等</option><option value="3">挑战</option></select>
        <select class="select" id="f-type"><option value="">全部题型</option><option value="choice">单选题</option><option value="judge">判断题</option></select>
        <select class="select" id="f-category"><option value="">全部分类</option></select>
        <input class="input" id="f-q" placeholder="搜索题干或解析…">
      </div>
      <button class="btn btn-soft btn-sm" data-role="search">搜索</button>
    </div>
    <div class="panel-box" style="padding:16px">
      <div id="question-table"><div class="loading-card"><div class="spinner"></div><span>加载题库…</span></div></div>
    </div>`;

  content.querySelector('#f-grade').value = questionState.grade;
  content.querySelector('#f-subject').value = questionState.subject;
  content.querySelector('#f-difficulty').value = questionState.difficulty;
  content.querySelector('#f-type').value = questionState.type;
  content.querySelector('#f-q').value = questionState.q;

  const fillCategoryFilter = () => {
    const sel = content.querySelector('#f-category');
    if (!sel) return;
    const list = questionState.subject ? categoryList(questionState.subject) : [];
    sel.innerHTML = [
      `<option value="">${questionState.subject ? '全部分类' : '全部分类（先选学科）'}</option>`,
      ...list.map((c) => `<option value="${c.key}">${c.icon} ${c.name}（${c.count}）</option>`),
    ].join('');
    sel.disabled = !questionState.subject;
    if (questionState.subject && list.some((c) => c.key === questionState.category)) sel.value = questionState.category;
    else {
      sel.value = '';
      questionState.category = '';
    }
  };
  fillCategoryFilter();

  content.querySelector('[data-role="new"]').onclick = () => openQuestionForm(null);
  content.querySelector('[data-role="import"]').onclick = openImport;
  content.querySelector('[data-role="export"]').onclick = async () => {
    try {
      const rows = await api.get('/admin/questions/export');
      downloadJson('brainopoly-questions.json', rows);
      toast(`已导出 ${rows.length} 道题目`, 'success');
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const doSearch = () => {
    questionState.page = 1;
    questionState.grade = content.querySelector('#f-grade').value;
    questionState.subject = content.querySelector('#f-subject').value;
    questionState.difficulty = content.querySelector('#f-difficulty').value;
    questionState.type = content.querySelector('#f-type').value;
    questionState.category = content.querySelector('#f-category').value;
    questionState.q = content.querySelector('#f-q').value.trim();
    loadQuestionTable(content);
  };
  content.querySelector('[data-role="search"]').onclick = doSearch;
  content.querySelector('#f-q').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doSearch();
  });
  ['#f-grade', '#f-difficulty', '#f-type', '#f-category'].forEach((sel) => {
    content.querySelector(sel).addEventListener('change', doSearch);
  });
  content.querySelector('#f-subject').addEventListener('change', (e) => {
    questionState.subject = e.target.value;
    questionState.category = '';
    fillCategoryFilter();
    doSearch();
  });

  await loadQuestionTable(content);
}

async function loadQuestionTable(content) {
  const host = content.querySelector('#question-table');
  if (!host) return;
  host.innerHTML = `<div class="loading-card"><div class="spinner"></div><span>加载题库…</span></div>`;
  const params = new URLSearchParams();
  params.set('page', questionState.page);
  params.set('pageSize', questionState.pageSize);
  if (questionState.grade) params.set('grade', questionState.grade);
  if (questionState.subject) params.set('subject', questionState.subject);
  if (questionState.difficulty) params.set('difficulty', questionState.difficulty);
  if (questionState.type) params.set('type', questionState.type);
  if (questionState.category && questionState.subject) params.set('category', questionState.category);
  if (questionState.q) params.set('q', questionState.q);
  let data;
  try {
    data = await api.get(`/admin/questions?${params.toString()}`);
  } catch (e) {
    host.innerHTML = `<div class="page-error">加载失败：${escapeHtml(e.message)}</div>`;
    return;
  }
  if (!data.questions.length) {
    host.innerHTML = emptyState('📭', '没有找到题目', '换个筛选条件，或新增一道题目吧。');
    return;
  }
  host.innerHTML = `
    <div class="table-wrap"><table class="data-table">
      <thead><tr><th>ID</th><th>年级</th><th>学科</th><th>分类</th><th>题型</th><th>难度</th><th>题目与选项</th><th>状态</th><th>操作</th></tr></thead>
      <tbody>
        ${data.questions
          .map(
            (q) => `<tr>
              <td class="muted">#${q.id}</td>
              <td class="nowrap">${gradeLabel(q.grade)}</td>
              <td class="nowrap"><span class="chip" style="background:${subjectColor(q.subject)}18;color:${subjectColor(
              q.subject
            )}">${subjectIcon(q.subject)} ${subjectName(q.subject)}</span></td>
              <td class="nowrap">${categoryName(q.subject, q.category) || '<span class="muted">—</span>'}</td>
              <td class="nowrap">${
                q.type === 'judge'
                  ? '<span class="badge badge-blue">✅ 判断题</span>'
                  : '<span class="badge">🅰️ 单选题</span>'
              }</td>
              <td>${diffBadge(q.difficulty)}</td>
              <td class="question-cell">
                <div class="q-text">${escapeHtml(q.question)}</div>
                ${q.explanation ? `<div class="q-exp">💡 ${escapeHtml(q.explanation)}</div>` : ''}
                <div class="option-list" style="margin-top:6px">
                  ${q.options
                    .map(
                      (o, i) =>
                        `<div class="opt-line ${i === q.answer ? 'right' : ''}"><span class="opt-key">${
                          q.type === 'judge' ? (i === 0 ? '✓' : '✗') : 'ABCD'[i]
                        }</span><span>${escapeHtml(o)}</span></div>`
                    )
                    .join('')}
                </div>
              </td>
              <td>${q.active ? '<span class="badge badge-green">已上线</span>' : '<span class="badge">已下线</span>'}</td>
              <td>
                <div class="row-actions">
                  <button class="btn btn-soft btn-sm" data-edit="${q.id}">编辑</button>
                  <button class="btn btn-ghost btn-sm" data-toggle="${q.id}">${q.active ? '下线' : '上线'}</button>
                  <button class="btn btn-ghost btn-sm" style="color:#d63a4e" data-del="${q.id}">删除</button>
                </div>
              </td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table></div>
    <div class="pagination">
      <span>共 ${data.total} 道题 · 第 ${data.page}/${data.pages || 1} 页</span>
      <button class="btn btn-ghost btn-sm" data-page="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>上一页</button>
      <button class="btn btn-ghost btn-sm" data-page="${data.page + 1}" ${
    data.page >= data.pages ? 'disabled' : ''
  }>下一页</button>
    </div>`;

  host.querySelectorAll('[data-edit]').forEach((btn) => {
    btn.onclick = () => {
      const q = data.questions.find((item) => String(item.id) === btn.dataset.edit);
      openQuestionForm(q);
    };
  });
  host.querySelectorAll('[data-del]').forEach((btn) => {
    btn.onclick = async () => {
      const q = data.questions.find((item) => String(item.id) === btn.dataset.del);
      const ok = await confirmDialog({
        title: '删除这道题目？',
        message: `「${q.question.slice(0, 30)}${q.question.length > 30 ? '…' : ''}」删除后不可恢复。`,
        confirmText: '删除',
        danger: true,
        icon: '🗑️',
      });
      if (!ok) return;
      try {
        await api.del(`/admin/questions/${q.id}`);
        toast('题目已删除', 'success');
        loadQuestionTable(content);
      } catch (e) {
        toast(e.message, 'error');
      }
    };
  });
  host.querySelectorAll('[data-toggle]').forEach((btn) => {
    btn.onclick = async () => {
      const q = data.questions.find((item) => String(item.id) === btn.dataset.toggle);
      try {
        await api.put(`/admin/questions/${q.id}`, {
          grade: q.grade,
          subject: q.subject,
          difficulty: q.difficulty,
          question: q.question,
          options: q.options,
          answer: q.answer,
          explanation: q.explanation,
          active: !q.active,
        });
        toast(q.active ? '题目已下线' : '题目已上线', 'success');
        loadQuestionTable(content);
      } catch (e) {
        toast(e.message, 'error');
      }
    };
  });
  host.querySelectorAll('[data-page]').forEach((btn) => {
    btn.onclick = () => {
      questionState.page = Number(btn.dataset.page);
      loadQuestionTable(content);
    };
  });
}

function openQuestionForm(q) {
  const editing = !!q;
  const grade = q ? q.grade : store.user ? store.user.grade : 3;
  const subject = q ? q.subject : 'math';
  const difficulty = q ? q.difficulty : 2;
  const options = q ? q.options : ['', '', '', ''];
  const answer = q ? q.answer : 0;
  const explanation = q ? q.explanation : '';
  const active = q ? !!q.active : true;
  const type = q ? q.type || 'choice' : 'choice';
  const category = q ? q.category || '' : '';
  const isJudge = type === 'judge';
  const judgeValues = ['正确', '错误'];

  const optionRowsHtml = (typeVal, values, answerIdx) => {
    const judge = typeVal === 'judge';
    const list = judge ? judgeValues : values;
    const keys = judge ? ['✓', '✗'] : ['A', 'B', 'C', 'D'];
    return list
      .map(
        (opt, i) => `<div class="option-row ${i === answerIdx ? 'correct-option' : ''}" data-row="${i}">
          <span class="opt-letter">${keys[i]}</span>
          <input class="input" name="option${i}" value="${escapeHtml(opt)}" placeholder="选项 ${keys[i]}" ${
            judge ? 'readonly' : 'required'
          }>
          <input class="answer-radio" type="radio" name="answer" value="${i}" ${i === answerIdx ? 'checked' : ''} title="设为正确答案">
        </div>`
      )
      .join('');
  };

  const { card } = openModal(
    `<div class="modal-head">
      <div><h3>${editing ? '编辑题目' : '新增题目'}</h3><p>题目会按照年级和难度随机出现在游戏中</p></div>
      <button class="modal-close" data-close>✕</button>
    </div>
    <form class="admin-form" id="question-form">
      <div class="field-row">
        <div class="field"><label>年级</label><select class="select" name="grade">${store.meta.grades
          .map((g) => `<option value="${g}" ${g === grade ? 'selected' : ''}>${gradeLabel(g)}</option>`)
          .join('')}</select></div>
        <div class="field"><label>学科</label><select class="select" name="subject">${Object.keys(store.meta.subjects)
          .map(
            (k) =>
              `<option value="${k}" ${k === subject ? 'selected' : ''}>${subjectIcon(k)} ${subjectName(k)}</option>`
          )
          .join('')}</select></div>
      </div>
      <div class="field-row">
        <div class="field"><label>难度</label><select class="select" name="difficulty">
          <option value="1" ${difficulty === 1 ? 'selected' : ''}>简单（20 分）</option>
          <option value="2" ${difficulty === 2 ? 'selected' : ''}>中等（30 分）</option>
          <option value="3" ${difficulty === 3 ? 'selected' : ''}>挑战（45 分）</option>
        </select></div>
        <div class="field"><label>状态</label>
          <label class="switch" style="margin-top:8px"><input type="checkbox" name="active" ${
            active ? 'checked' : ''
          }><span class="track"></span>上线到游戏题库</label>
        </div>
      </div>
      <div class="field-row">
        <div class="field"><label>题型</label><select class="select" name="type">
          <option value="choice" ${isJudge ? '' : 'selected'}>单选题（4 个选项）</option>
          <option value="judge" ${isJudge ? 'selected' : ''}>判断题（正确 / 错误）</option>
        </select></div>
        <div class="field"><label>题目分类</label><select class="select" name="category">
          <option value="" ${category ? '' : 'selected'}>自动识别</option>
          ${categoryList(subject)
            .map((c) => `<option value="${c.key}" ${c.key === category ? 'selected' : ''}>${c.icon} ${c.name}</option>`)
            .join('')}
        </select></div>
      </div>
      <div class="field"><label>题干</label><textarea class="textarea" name="question" rows="3" required placeholder="请输入题目内容…">${escapeHtml(
        q ? q.question : ''
      )}</textarea></div>
      <div class="field">
        <label id="option-label">${isJudge ? '选项（正确 / 错误）' : '选项（点击左侧圆点选择正确答案）'}</label>
        <div id="option-rows">
          ${optionRowsHtml(type, isJudge ? judgeValues : options, isJudge ? Math.min(answer, 1) : answer)}
        </div>
        <div class="field-hint" id="option-hint">${
          isJudge
            ? '判断题固定为「正确 / 错误」两个选项，点击圆点选中正确答案。'
            : '必须填写 4 个不重复的选项，并选中 1 个正确答案。'
        }</div>
      </div>
      <div class="field"><label>解析（可选）</label><textarea class="textarea" name="explanation" rows="2" placeholder="答错时会展示给小朋友的解题思路…">${escapeHtml(
        explanation
      )}</textarea></div>
    </form>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-close>取消</button>
      <button class="btn btn-primary" data-role="save">${editing ? '保存修改' : '创建题目'}</button>
    </div>`,
    { wide: true }
  );

  card.querySelectorAll('[data-close]').forEach((btn) => (btn.onclick = () => closeModal()));
  const bindAnswerRadios = () => {
    card.querySelectorAll('input[name="answer"]').forEach((radio) => {
      radio.onchange = () => {
        card.querySelectorAll('#option-rows .option-row').forEach((row) => {
          row.classList.toggle('correct-option', Number(row.dataset.row) === Number(radio.value));
        });
      };
    });
  };
  bindAnswerRadios();

  const applyType = (typeVal, values, answerIdx) => {
    const judge = typeVal === 'judge';
    const list = judge ? judgeValues : values && values.length === 4 ? values : ['', '', '', ''];
    const idx = judge ? Math.min(answerIdx || 0, 1) : answerIdx || 0;
    card.querySelector('#option-rows').innerHTML = optionRowsHtml(typeVal, list, idx);
    const label = card.querySelector('#option-label');
    if (label) label.textContent = judge ? '选项（正确 / 错误）' : '选项（点击左侧圆点选择正确答案）';
    const hint = card.querySelector('#option-hint');
    if (hint)
      hint.textContent = judge
        ? '判断题固定为「正确 / 错误」两个选项，点击圆点选中正确答案。'
        : '必须填写 4 个不重复的选项，并选中 1 个正确答案。';
    bindAnswerRadios();
  };
  card.querySelector('select[name="type"]').onchange = (e) => {
    const rows = [...card.querySelectorAll('#option-rows .option-row')];
    const values = rows.length === 4 ? rows.map((row) => row.querySelector('input[name^="option"]').value) : ['', '', '', ''];
    const checked = card.querySelector('input[name="answer"]:checked');
    applyType(e.target.value, values, checked ? Number(checked.value) : 0);
  };
  card.querySelector('select[name="subject"]').onchange = (e) => {
    const catSel = card.querySelector('select[name="category"]');
    if (!catSel) return;
    catSel.innerHTML = [
      '<option value="">自动识别</option>',
      ...categoryList(e.target.value).map((c) => `<option value="${c.key}">${c.icon} ${c.name}</option>`),
    ].join('');
  };
  card.querySelector('[data-role="save"]').onclick = async (e) => {
    const btn = e.currentTarget;
    const form = card.querySelector('#question-form');
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    const typeVal = String(fd.get('type') || 'choice');
    const judge = typeVal === 'judge';
    const payload = {
      grade: Number(fd.get('grade')),
      subject: String(fd.get('subject')),
      difficulty: Number(fd.get('difficulty')),
      type: typeVal,
      category: String(fd.get('category') || ''),
      question: String(fd.get('question') || '').trim(),
      options: judge ? ['正确', '错误'] : [0, 1, 2, 3].map((i) => String(fd.get(`option${i}`) || '').trim()),
      answer: Number(fd.get('answer') || 0),
      explanation: String(fd.get('explanation') || '').trim(),
      active: !!fd.get('active'),
    };
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      if (editing) await api.put(`/admin/questions/${q.id}`, payload);
      else await api.post('/admin/questions', payload);
      toast(editing ? '题目已更新' : '题目已创建', 'success');
      closeModal(true);
      reloadQuestionsIfVisible();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = editing ? '保存修改' : '创建题目';
    }
  };
}

function reloadQuestionsIfVisible() {
  if (activeTab !== 'questions') return;
  const content = contentEl();
  if (content) loadQuestionTable(content);
}

function openImport() {
  const example = JSON.stringify(
    [
      {
        grade: 3,
        subject: 'math',
        difficulty: 2,
        type: 'choice',
        category: 'applied',
        question: '小明有 3 个苹果，又买了 5 个，一共有几个苹果？',
        options: ['6 个', '7 个', '8 个', '9 个'],
        answer: 2,
        explanation: '3 + 5 = 8，所以一共有 8 个苹果。',
        active: true,
      },
      {
        grade: 3,
        subject: 'math',
        difficulty: 1,
        type: 'judge',
        category: 'number',
        question: '0 既不是正数也不是负数。',
        options: ['正确', '错误'],
        answer: 0,
        explanation: '0 是正数和负数的分界点。',
        active: true,
      },
    ],
    null,
    2
  );
  const { card } = openModal(
    `<div class="modal-head">
      <div><h3>批量导入题目</h3><p>支持 JSON 数组，一次导入多道题目</p></div>
      <button class="modal-close" data-close>✕</button>
    </div>
    <div class="modal-body">
      <div class="json-hint">格式说明：<code>grade</code> 1-6，<code>subject</code> 为 math / chinese / english / science，<code>difficulty</code> 1-3；单选题 <code>type</code> 为 choice，需要 4 个不重复选项，<code>answer</code> 为正确选项下标 0-3；判断题 <code>type</code> 为 judge，<code>options</code> 固定为 ["正确","错误"]，<code>answer</code> 填 0 或 1；<code>category</code> 选填分类 key，留空会自动识别。</div>
      <textarea class="import-area" id="import-text" placeholder="${escapeHtml(example)}"></textarea>
      <div id="import-result"></div>
    </div>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-close>取消</button>
      <button class="btn btn-primary" data-role="import-submit">开始导入</button>
    </div>`,
    { wide: true }
  );
  card.querySelectorAll('[data-close]').forEach((btn) => (btn.onclick = () => closeModal()));
  card.querySelector('[data-role="import-submit"]').onclick = async (e) => {
    const text = card.querySelector('#import-text').value.trim();
    const result = card.querySelector('#import-result');
    if (!text) return toast('请粘贴题目 JSON', 'error');
    let items;
    try {
      const parsed = JSON.parse(text);
      items = Array.isArray(parsed) ? parsed : parsed.items;
    } catch (err) {
      result.innerHTML = `<div class="login-error">JSON 格式错误：${escapeHtml(err.message)}</div>`;
      return;
    }
    if (!Array.isArray(items)) {
      result.innerHTML = '<div class="login-error">请提供题目数组</div>';
      return;
    }
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '正在导入…';
    try {
      const res = await api.post('/admin/questions/import', items);
      result.innerHTML = `<div class="answer-feedback ${res.failed ? 'bad' : 'good'}">
        <div class="feedback-title">${res.failed ? '部分导入完成' : '导入成功'}</div>
        <div class="explanation">成功导入 <b>${res.imported}</b> 道题目${res.failed ? `，失败 <b>${res.failed}</b> 道` : ''}。</div>
        ${
          res.errors && res.errors.length
            ? `<div class="explanation">${res.errors
                .slice(0, 8)
                .map((x) => `第 ${x.index + 1} 条：${escapeHtml(x.error)}`)
                .join('<br>')}</div>`
            : ''
        }
      </div>`;
      toast(`成功导入 ${res.imported} 道题目`, res.failed ? 'info' : 'success');
      reloadQuestionsIfVisible();
      btn.disabled = false;
      btn.textContent = '继续导入';
    } catch (err) {
      result.innerHTML = `<div class="login-error">${escapeHtml(err.message)}</div>`;
      btn.disabled = false;
      btn.textContent = '开始导入';
    }
  };
}

/* =========================================================
   地图管理
   ========================================================= */
async function renderMaps(content) {
  content.innerHTML = `
    <div class="admin-head">
      <div><h2>地图管理</h2><p>按「路径步数」随机生成闭环公路，玩家开局时可自由选择</p></div>
      <button class="btn btn-primary" data-role="gen-map">✨ 随机生成地图</button>
    </div>
    <div class="admin-toolbar">
      <div class="segmented" data-role="map-size-filter">
        ${MAP_STEP_FILTERS.map(
          (f) => `<button class="seg-btn ${mapSizeFilter === f.key ? 'active' : ''}" data-size="${f.key}">${f.label}</button>`
        ).join('')}
      </div>
      <span class="muted tiny" id="map-count"></span>
    </div>
    <div id="map-library"><div class="loading-card"><div class="spinner"></div><span>加载地图库…</span></div></div>`;

  content.querySelectorAll('[data-role="map-size-filter"] .seg-btn').forEach((btn) => {
    btn.onclick = () => {
      mapSizeFilter = Number(btn.dataset.size);
      content.querySelectorAll('[data-role="map-size-filter"] .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      paintMapLibrary(content);
    };
  });

  content.querySelector('[data-role="gen-map"]').onclick = async () => {
    let data;
    try {
      data = await api.get('/admin/maps');
    } catch (e) {
      return toast(e.message, 'error');
    }
    openMapGenerator(content, data.themes || [], data.steps || { min: 8, max: 300, default: 50 });
  };

  await paintMapLibrary(content);
}

async function paintMapLibrary(content) {
  const host = content.querySelector('#map-library');
  if (!host) return;
  host.innerHTML = `<div class="loading-card"><div class="spinner"></div><span>加载地图库…</span></div>`;
  let data;
  try {
    data = await api.get('/admin/maps');
  } catch (e) {
    host.innerHTML = `<div class="page-error">加载失败：${escapeHtml(e.message)}</div>`;
    return;
  }
  if (activeTab !== 'maps') return;
  const all = data.maps || [];
  const maps = mapSizeFilter
    ? all.filter(MAP_STEP_FILTERS.find((f) => f.key === mapSizeFilter)?.test || (() => true))
    : all;
  const countEl = content.querySelector('#map-count');
  if (countEl) countEl.textContent = `共 ${all.length} 张地图 · 当前显示 ${maps.length} 张 · 已启用 ${all.filter((m) => m.active).length} 张`;

  if (!maps.length) {
    host.innerHTML = emptyState('🗺️', '还没有地图', '点击右上角「随机生成地图」创建第一张主题地图吧。');
    return;
  }

  host.innerHTML = `<div class="map-admin-grid">
    ${maps
      .map((m) => {
        const theme = data.themes.find((t) => t.key === m.theme);
        return `<div class="map-admin-card ${m.active ? '' : 'off'}">
          <div class="mac-head" style="--theme:${m.themeColor}">
            <span class="mac-icon">${m.themeIcon || '🗺️'}</span>
            <div class="mac-title">
              <b>${escapeHtml(m.name)}</b>
              <span>${escapeHtml(m.themeName || m.theme)}${theme ? ` · ${theme.nameCount} 个地产词` : ''} · ${m.size} 步</span>
            </div>
            <span class="badge ${m.active ? 'badge-green' : ''}">${m.active ? '启用中' : '已停用'}</span>
          </div>
          <div class="mac-stats">
            <span>🏠 ${m.propertyCount} 地产</span>
            <span>🍀 ${m.eventCount} 事件</span>
            <span>🎁 ${m.bonusCount} 奖励</span>
          </div>
          <div class="mac-actions">
            <button class="btn btn-soft btn-sm" data-preview="${m.id}">查看地图</button>
            <button class="btn btn-ghost btn-sm" data-rename="${m.id}">重命名</button>
            <button class="btn btn-ghost btn-sm" data-toggle="${m.id}">${m.active ? '停用' : '启用'}</button>
            <button class="btn btn-ghost btn-sm" style="color:#d63a4e" data-mdel="${m.id}">删除</button>
          </div>
        </div>`;
      })
      .join('')}
  </div>`;

  host.querySelectorAll('[data-preview]').forEach((btn) => {
    btn.onclick = () => openMapPreview(Number(btn.dataset.preview));
  });
  host.querySelectorAll('[data-rename]').forEach((btn) => {
    btn.onclick = () => {
      const map = all.find((m) => String(m.id) === btn.dataset.rename);
      if (map) openMapRename(content, map);
    };
  });
  host.querySelectorAll('[data-toggle]').forEach((btn) => {
    btn.onclick = async () => {
      const map = all.find((m) => String(m.id) === btn.dataset.toggle);
      if (!map) return;
      try {
        await api.put(`/admin/maps/${map.id}`, { name: map.name, active: !map.active });
        toast(map.active ? '地图已停用，玩家将无法再选择它' : '地图已启用', 'success');
        paintMapLibrary(content);
      } catch (e) {
        toast(e.message, 'error');
      }
    };
  });
  host.querySelectorAll('[data-mdel]').forEach((btn) => {
    btn.onclick = async () => {
      const map = all.find((m) => String(m.id) === btn.dataset.mdel);
      if (!map) return;
      const ok = await confirmDialog({
        title: '删除这张地图？',
        message: `「${map.name}」将从地图库中移除，已开局的对局不受影响，删除后不可恢复。`,
        confirmText: '删除',
        danger: true,
        icon: '🗑️',
      });
      if (!ok) return;
      try {
        await api.del(`/admin/maps/${map.id}`);
        toast('地图已删除', 'success');
        paintMapLibrary(content);
      } catch (e) {
        toast(e.message, 'error');
      }
    };
  });
}

function openMapPreview(id) {
  const { card } = openModal(`<div class="loading-card"><div class="spinner"></div><span>加载地图…</span></div>`, { wide: true });
  api
    .get(`/admin/maps/${id}`)
    .then(({ map }) => {
      const tiles = map.tiles || [];
      const colCount = Math.max(1, ...tiles.map((t) => Number(t.gx) + 1));
      const rowCount = Math.max(1, ...tiles.map((t) => Number(t.gy) + 1));
      const lands = [
        { key: 'commercial', name: '商业', icon: '🏪', color: '#ff7a59' },
        { key: 'residential', name: '居民', icon: '🏠', color: '#4f7cff' },
        { key: 'industrial', name: '工业', icon: '🏭', color: '#7f8ba1' },
        { key: 'education', name: '教育', icon: '🎓', color: '#16a97a' },
      ];
      const landOf = (t) => lands.find((l) => l.key === t.landType) || lands[1];
      const counts = Object.fromEntries(lands.map((l) => [l.key, 0]));
      tiles.forEach((t) => {
        if (t.type === 'property') counts[landOf(t).key] += 1;
      });
      card.innerHTML = `
        <div class="modal-head">
          <div><h3>${escapeHtml(map.name)}</h3><p>${escapeHtml(map.themeName)} · ${map.size} 步 · ${map.propertyCount} 块地产 · ${lands
            .map((l) => `${l.icon}${counts[l.key]}`)
            .join(' ')}</p></div>
          <button class="modal-close" data-close>✕</button>
        </div>
        <div class="map-preview-wrap">
          <div class="map-preview-grid" style="--cols:${colCount};min-width:${Math.min(1180, Math.max(640, colCount * 56))}px;grid-template-rows:repeat(${rowCount},minmax(42px,auto))">
            ${tiles
              .map((t) => {
                const land = t.type === 'property' ? landOf(t) : null;
                return `<div class="mp-tile type-${t.type}" title="${escapeHtml(t.name)}${
                  t.type === 'property' ? ` · 价格 ${t.price} · 随机建筑 ${(Number(t.buildingVariant) || 0) + 1}/5` : ''
                }" style="grid-column:${Number(t.gx) + 1};grid-row:${Number(
                  t.gy
                ) + 1};${land ? `--tc:${land.color}` : ''}">
                  <span class="mp-icon">${land ? land.icon : t.icon}</span>
                  <span class="mp-name">${escapeHtml(t.name)}</span>
                  ${t.type === 'property' ? `<span class="mp-price">${t.price}</span>` : ''}
                </div>`;
              })
              .join('')}
          </div>
        </div>
        <div class="map-legend-row">
          <span><i class="ml-dot" style="background:#ffc93c"></i>起点</span>
          <span><i class="ml-dot" style="background:#ffd166"></i>事件</span>
          <span><i class="ml-dot" style="background:#7ed957"></i>奖励</span>
          <span>地产颜色 = 土地类型（数字为地价）：</span>
          ${lands
            .map((l) => `<span><i class="ml-dot" style="background:${l.color}"></i>${l.icon} ${l.name}用地</span>`)
            .join('')}
        </div>
        <div class="modal-actions"><button class="btn btn-primary" data-close>关闭</button></div>`;
      card.querySelectorAll('[data-close]').forEach((btn) => (btn.onclick = () => closeModal()));
    })
    .catch((e) => {
      card.innerHTML = `<div class="page-error">加载地图失败：${escapeHtml(e.message)}</div>`;
    });
}

function openMapRename(content, map) {
  const { card, close } = openModal(
    `<div class="modal-head">
      <div><h3>重命名地图</h3><p>玩家在地图选择器里会看到这个名称</p></div>
      <button class="modal-close" data-close>✕</button>
    </div>
    <div class="field"><label>地图名称</label><input class="input" id="map-name-input" maxlength="40" value="${escapeHtml(
      map.name
    )}"></div>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-close>取消</button>
      <button class="btn btn-primary" data-role="save-name">保存</button>
    </div>`
  );
  card.querySelectorAll('[data-close]').forEach((btn) => (btn.onclick = () => close()));
  card.querySelector('[data-role="save-name"]').onclick = async () => {
    const name = card.querySelector('#map-name-input').value.trim();
    if (!name) return toast('请输入地图名称', 'error');
    try {
      await api.put(`/admin/maps/${map.id}`, { name, active: map.active });
      toast('地图名称已更新', 'success');
      close();
      paintMapLibrary(content);
    } catch (e) {
      toast(e.message, 'error');
    }
  };
}

function openMapGenerator(content, themes, stepsMeta) {
  if (!themes.length) return toast('没有可用主题', 'error');
  const minSteps = Number(stepsMeta.min) || 8;
  const maxSteps = Number(stepsMeta.max) || 300;
  let theme = themes[0].key;
  let stepCount = Math.min(maxSteps, Math.max(minSteps, Number(stepsMeta.default) || 50));
  const themeButtons = (selected) =>
    themes
      .map(
        (t) => `<button type="button" class="theme-choice ${t.key === selected ? 'active' : ''}" data-theme="${t.key}" style="--theme:${t.color}">
          <span class="tc-icon">${t.icon}</span>
          <b>${escapeHtml(t.name)}</b>
          <small>${t.nameCount} 个地产词</small>
        </button>`
      )
      .join('');

  const { card, close } = openModal(
    `<div class="modal-head">
      <div><h3>✨ 随机生成地图</h3><p>选择主题与路径步数，公路形状每次随机，路边空地按四类土地分布并随机分配建筑外观</p></div>
      <button class="modal-close" data-close>✕</button>
    </div>
    <div class="map-gen-form">
      <div class="field">
        <label>1. 选择主题</label>
        <div class="theme-grid" id="theme-grid">${themeButtons(theme)}</div>
      </div>
      <div class="field-row">
        <div class="field">
          <label>2. 路径步数（${minSteps}-${maxSteps}）</label>
          <input class="input" type="number" id="gen-steps" min="${minSteps}" max="${maxSteps}" step="2" value="${stepCount}">
          <div class="field-hint">闭环公路只能由偶数步构成，输入奇数会自动取偶数；步数越多地图越大、地产越多。</div>
        </div>
        <div class="field">
          <label>3. 生成数量（1-20）</label>
          <input class="input" type="number" id="gen-count" value="1" min="1" max="20">
        </div>
      </div>
      <div class="field">
        <label>4. 地图名称（可选）</label>
        <input class="input" id="gen-name" maxlength="40" placeholder="留空则按主题自动命名，例如「星际远征 · 100 步」">
      </div>
      <div class="map-gen-hint">每张地图会自动生成起点、事件格、奖励格和 4 级地产，并在玩家开局的地图选择器中立即可用。</div>
    </div>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-close>取消</button>
      <button class="btn btn-primary" data-role="do-generate">开始生成 ✨</button>
    </div>`,
    { wide: true }
  );

  card.querySelectorAll('[data-close]').forEach((btn) => (btn.onclick = () => close()));
  card.querySelectorAll('#theme-grid [data-theme]').forEach((btn) => {
    btn.onclick = () => {
      theme = btn.dataset.theme;
      card.querySelectorAll('#theme-grid [data-theme]').forEach((b) => b.classList.toggle('active', b === btn));
    };
  });
  const stepsInput = card.querySelector('#gen-steps');
  stepsInput.onchange = () => {
    stepCount = Math.min(maxSteps, Math.max(minSteps, Number(stepsInput.value) || minSteps));
    stepsInput.value = String(stepCount);
  };
  card.querySelector('[data-role="do-generate"]').onclick = async (e) => {
    const btn = e.currentTarget;
    const count = Math.max(1, Math.min(20, Number(card.querySelector('#gen-count').value) || 1));
    const name = card.querySelector('#gen-name').value.trim();
    stepCount = Math.min(maxSteps, Math.max(minSteps, Number(stepsInput.value) || minSteps));
    btn.disabled = true;
    btn.textContent = '正在生成…';
    try {
      const res = await api.post('/admin/maps/generate', { theme, steps: stepCount, count, name });
      toast(`成功生成 ${res.created} 张地图（${res.steps || stepCount} 步），玩家现在就能选择啦`, 'success', 2600);
      close();
      paintMapLibrary(content);
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = '开始生成 ✨';
    }
  };
}

/* =========================================================
   事件管理
   ========================================================= */
function themeLabel(key) {
  if (!key) return '通用（所有主题）';
  const theme = (store.meta.themes || []).find((t) => t.key === key);
  return theme ? `${theme.icon} ${theme.name}` : key;
}

function themeOptions(selected) {
  return `<option value="">通用（所有主题）</option>${(store.meta.themes || [])
    .map(
      (t) =>
        `<option value="${t.key}" ${t.key === selected ? 'selected' : ''}>${t.icon} ${escapeHtml(t.name)}</option>`
    )
    .join('')}`;
}

async function renderEvents(content) {
  content.innerHTML = `
    <div class="admin-head">
      <div><h2>事件管理</h2><p>事件格会从对应地图主题的正面事件中抽取；负面意外按概率随机触发</p></div>
      <button class="btn btn-primary" data-role="add-event">+ 新增事件</button>
    </div>
    <div class="admin-toolbar">
      <div class="segmented" data-role="event-type-filter">
        <button class="seg-btn ${eventState.type === '' ? 'active' : ''}" data-type="">全部</button>
        <button class="seg-btn ${eventState.type === 'positive' ? 'active' : ''}" data-type="positive">正面事件</button>
        <button class="seg-btn ${eventState.type === 'negative' ? 'active' : ''}" data-type="negative">负面意外</button>
      </div>
      <select class="select" data-role="event-theme-filter" style="max-width:220px">
        <option value="">全部主题</option>
        <option value="generic" ${eventState.theme === 'generic' ? 'selected' : ''}>通用（所有主题）</option>
        ${(store.meta.themes || [])
          .map(
            (t) =>
              `<option value="${t.key}" ${eventState.theme === t.key ? 'selected' : ''}>${t.icon} ${escapeHtml(
                t.name
              )}</option>`
          )
          .join('')}
      </select>
      <span class="muted tiny" id="event-count"></span>
    </div>
    <div id="event-table"><div class="loading-card"><div class="spinner"></div><span>加载事件库…</span></div></div>`;

  content.querySelectorAll('[data-role="event-type-filter"] .seg-btn').forEach((btn) => {
    btn.onclick = () => {
      eventState.type = btn.dataset.type;
      content
        .querySelectorAll('[data-role="event-type-filter"] .seg-btn')
        .forEach((b) => b.classList.toggle('active', b === btn));
      loadEventTable(content);
    };
  });
  const themeSel = content.querySelector('[data-role="event-theme-filter"]');
  themeSel.onchange = () => {
    eventState.theme = themeSel.value;
    loadEventTable(content);
  };
  content.querySelector('[data-role="add-event"]').onclick = () => openEventForm(null);

  await loadEventTable(content);
}

async function loadEventTable(content) {
  const host = content.querySelector('#event-table');
  if (!host) return;
  host.innerHTML = loadingCard('加载事件库…');
  const params = new URLSearchParams();
  if (eventState.type) params.set('type', eventState.type);
  if (eventState.theme) params.set('theme', eventState.theme);
  let data;
  try {
    data = await api.get(`/admin/events?${params.toString()}`);
  } catch (e) {
    host.innerHTML = `<div class="page-error">加载失败：${escapeHtml(e.message)}</div>`;
    return;
  }
  if (activeTab !== 'events') return;
  const events = data.events || [];
  const countEl = content.querySelector('#event-count');
  if (countEl) {
    const rate = Math.round((Number(data.riskRate) || 0) * 100);
    countEl.textContent = `共 ${events.length} 个事件 · 每次掷骰负面意外概率 ${rate}%`;
  }
  if (!events.length) {
    host.innerHTML = emptyState('🎲', '没有找到事件', '换个筛选条件，或点击右上角新增一个事件吧。');
    return;
  }
  host.innerHTML = `
    <div class="table-wrap"><table class="data-table">
      <thead><tr><th>ID</th><th>类型</th><th>适用主题</th><th>事件内容</th><th>积分</th><th>状态</th><th>操作</th></tr></thead>
      <tbody>
        ${events
          .map(
            (ev) => `<tr>
              <td class="muted">#${ev.id}</td>
              <td class="nowrap">${
                ev.type === 'positive'
                  ? '<span class="badge badge-green">正面</span>'
                  : '<span class="badge badge-red">负面</span>'
              }</td>
              <td class="nowrap">${escapeHtml(themeLabel(ev.theme))}</td>
              <td class="question-cell">
                <div class="q-text">${escapeHtml(ev.icon || '✨')} ${escapeHtml(ev.title)}</div>
                <div class="q-exp">${escapeHtml(ev.text)}</div>
              </td>
              <td class="nowrap"><b style="color:${ev.points >= 0 ? '#16a97a' : '#d63a4e'}">${ev.points > 0 ? '+' : ''}${
              ev.points
            }</b></td>
              <td>${ev.active ? '<span class="badge badge-green">已启用</span>' : '<span class="badge">已停用</span>'}</td>
              <td>
                <div class="row-actions">
                  <button class="btn btn-soft btn-sm" data-edit="${ev.id}">编辑</button>
                  <button class="btn btn-ghost btn-sm" data-toggle="${ev.id}">${ev.active ? '停用' : '启用'}</button>
                  <button class="btn btn-ghost btn-sm" style="color:#d63a4e" data-del="${ev.id}">删除</button>
                </div>
              </td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table></div>`;

  host.querySelectorAll('[data-edit]').forEach((btn) => {
    btn.onclick = () => {
      const ev = events.find((item) => String(item.id) === btn.dataset.edit);
      openEventForm(ev);
    };
  });
  host.querySelectorAll('[data-toggle]').forEach((btn) => {
    btn.onclick = async () => {
      const ev = events.find((item) => String(item.id) === btn.dataset.toggle);
      try {
        await api.put(`/admin/events/${ev.id}`, {
          type: ev.type,
          theme: ev.theme,
          icon: ev.icon,
          title: ev.title,
          text: ev.text,
          points: Math.abs(ev.points),
          active: !ev.active,
        });
        toast(ev.active ? '事件已停用' : '事件已启用', 'success');
        loadEventTable(content);
      } catch (e) {
        toast(e.message, 'error');
      }
    };
  });
  host.querySelectorAll('[data-del]').forEach((btn) => {
    btn.onclick = async () => {
      const ev = events.find((item) => String(item.id) === btn.dataset.del);
      const ok = await confirmDialog({
        title: '删除这个事件？',
        message: `「${ev.title}」删除后不可恢复。`,
        confirmText: '删除',
        danger: true,
        icon: '🗑️',
      });
      if (!ok) return;
      try {
        await api.del(`/admin/events/${ev.id}`);
        toast('事件已删除', 'success');
        loadEventTable(content);
      } catch (e) {
        toast(e.message, 'error');
      }
    };
  });
}

function openEventForm(ev) {
  const editing = !!ev;
  const type = ev ? ev.type : 'positive';
  const theme = ev ? ev.theme : eventState.theme === 'generic' ? '' : eventState.theme || '';
  const icon = ev ? ev.icon : '✨';
  const title = ev ? ev.title : '';
  const text = ev ? ev.text : '';
  const points = ev ? Math.abs(ev.points) : 30;
  const active = ev ? !!ev.active : true;

  const { card } = openModal(
    `<div class="modal-head">
      <div><h3>${editing ? '编辑事件' : '新增事件'}</h3><p>正面事件在事件格触发，负面意外按概率随机出现</p></div>
      <button class="modal-close" data-close>✕</button>
    </div>
    <form class="admin-form" id="event-form">
      <div class="field-row">
        <div class="field"><label>事件类型</label><select class="select" name="type">
          <option value="positive" ${type === 'positive' ? 'selected' : ''}>正面事件（获得积分）</option>
          <option value="negative" ${type === 'negative' ? 'selected' : ''}>负面意外（扣除积分）</option>
        </select></div>
        <div class="field"><label>适用地图主题</label><select class="select" name="theme">${themeOptions(theme)}</select></div>
      </div>
      <div class="field-row">
        <div class="field"><label>图标（表情）</label><input class="input" name="icon" maxlength="4" value="${escapeHtml(
          icon
        )}" required></div>
        <div class="field"><label>积分数值</label><input class="input" type="number" name="points" min="1" max="200" value="${points}" required></div>
      </div>
      <div class="field"><label>事件标题</label><input class="input" name="title" maxlength="20" value="${escapeHtml(
        title
      )}" placeholder="例如：图书馆寻宝" required></div>
      <div class="field"><label>事件文案</label><textarea class="textarea" name="text" rows="3" maxlength="80" placeholder="描述发生了什么，积分数值会另外展示…" required>${escapeHtml(
        text
      )}</textarea></div>
      <div class="field">
        <label class="switch"><input type="checkbox" name="active" ${
          active ? 'checked' : ''
        }><span class="track"></span>启用该事件</label>
      </div>
      <div class="field-hint">正面事件只会在匹配地图主题的事件格出现（通用事件适用于所有地图）；负面意外与主题无关，按游戏设置中的概率触发。</div>
    </form>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-close>取消</button>
      <button class="btn btn-primary" data-role="save">${editing ? '保存修改' : '创建事件'}</button>
    </div>`,
    { wide: true }
  );

  card.querySelectorAll('[data-close]').forEach((btn) => (btn.onclick = () => closeModal()));
  card.querySelector('[data-role="save"]').onclick = async (e) => {
    const btn = e.currentTarget;
    const form = card.querySelector('#event-form');
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    const payload = {
      type: String(fd.get('type')),
      theme: String(fd.get('theme') || ''),
      icon: String(fd.get('icon') || '').trim(),
      title: String(fd.get('title') || '').trim(),
      text: String(fd.get('text') || '').trim(),
      points: Number(fd.get('points')),
      active: !!fd.get('active'),
    };
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      if (editing) await api.put(`/admin/events/${ev.id}`, payload);
      else await api.post('/admin/events', payload);
      toast(editing ? '事件已更新' : '事件已创建', 'success');
      closeModal(true);
      reloadEventsIfVisible();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = editing ? '保存修改' : '创建事件';
    }
  };
}

function reloadEventsIfVisible() {
  if (activeTab !== 'events') return;
  const content = contentEl();
  if (content) loadEventTable(content);
}

/* =========================================================
   游戏设置
   ========================================================= */
async function renderSettings(content) {
  let settings;
  try {
    const res = await api.get('/admin/settings');
    settings = res.settings;
  } catch (e) {
    content.innerHTML = `<div class="page-error">加载失败：${escapeHtml(e.message)}</div>`;
    return;
  }

  const fieldCard = (label, key, hint, type = 'number', min = '', max = '', step = '1') => `
    <div class="setting-card">
      <label>${label}</label>
      ${hint ? `<span class="sc-hint">${hint}</span>` : ''}
      <input class="input" type="${type}" name="${key}" value="${escapeHtml(settings[key])}" ${
    min !== '' ? `min="${min}"` : ''
  } ${max !== '' ? `max="${max}"` : ''} ${step ? `step="${step}"` : ''}>
    </div>`;

  content.innerHTML = `
    <div class="admin-head"><div><h2>游戏设置</h2><p>调整后对之后创建的新游戏生效</p></div></div>
    <form id="settings-form">
      <div class="panel-box" style="margin-bottom:16px">
        <div class="section-head"><div><h2>基础信息</h2><p>展示在登录页和首页</p></div></div>
        <div class="setting-grid">
          ${fieldCard('网站名称', 'siteName', '显示在顶部导航和登录页', 'text')}
          ${fieldCard('首页公告', 'announcement', '留空则不显示公告栏', 'text')}
        </div>
      </div>
      <div class="panel-box" style="margin-bottom:16px">
        <div class="section-head"><div><h2>积分与经济</h2><p>控制答题奖励、买地和租金</p></div></div>
        <div class="setting-grid">
          ${fieldCard('初始积分', 'startingPoints', '每位玩家开局拥有的积分（50-1000）', 'number', 50, 1000)}
          ${fieldCard('经过起点奖励', 'startBonus', '每次经过或停在起点获得的积分（0-100）', 'number', 0, 100)}
          ${fieldCard('简单题奖励', 'rewardEasy', '答对简单题的积分（5-100）', 'number', 5, 100)}
          ${fieldCard('中等题奖励', 'rewardMedium', '答对中等题的积分（5-150）', 'number', 5, 150)}
          ${fieldCard('挑战题奖励', 'rewardHard', '答对挑战题的积分（5-200）', 'number', 5, 200)}
          ${fieldCard('租金比例', 'rentRate', '租金 = 地产价格 × 比例，取整到 5（0.1-0.6）', 'number', 0.1, 0.6, '0.05')}
          <div class="setting-card">
            <label>连对奖励</label>
            <span class="sc-hint">连续答对指定题数后额外加分</span>
            <label class="switch"><input type="checkbox" name="streakEnabled" ${
              settings.streakEnabled ? 'checked' : ''
            }><span class="track"></span>启用连对奖励</label>
            <div class="field-row">
              <input class="input" type="number" name="streakLength" value="${settings.streakLength}" min="2" max="10">
              <input class="input" type="number" name="streakBonus" value="${settings.streakBonus}" min="0" max="100" placeholder="奖励积分">
            </div>
            <span class="sc-hint">左：连对题数（2-10） · 右：奖励积分（0-100）</span>
          </div>
          <div class="setting-card">
            <label>随机事件</label>
            <span class="sc-hint">棋盘上的幸运星、神秘事件、转盘</span>
            <label class="switch"><input type="checkbox" name="enableEvents" ${
              settings.enableEvents ? 'checked' : ''
            }><span class="track"></span>启用随机事件</label>
            <label class="switch"><input type="checkbox" name="botSkillEnabled" checked disabled><span class="track"></span>机器人会主动买地</label>
          </div>
          <div class="setting-card">
            <label>负面意外概率</label>
            <span class="sc-hint">每次掷骰后触发扣分意外的概率（0-0.5）</span>
            <input class="input" type="number" name="eventRiskRate" min="0" max="0.5" step="0.01" value="${escapeHtml(
              settings.eventRiskRate
            )}">
            <span class="sc-hint">0.1 表示 1/10，默认 0.1</span>
          </div>
        </div>
      </div>
      <div class="panel-box">
        <div class="section-head"><div><h2>对局设置</h2><p>新游戏创建时的默认参数</p></div></div>
        <div class="setting-grid">
          ${fieldCard('默认轮数', 'defaultRounds', '创建游戏时的默认轮数（3-20）', 'number', 3, 20)}
          ${fieldCard('默认机器人数量', 'defaultBots', '1-3 位机器人对手', 'number', 1, 3)}
          ${fieldCard('答题时间', 'questionTime', '每道题的倒计时秒数（10-120）', 'number', 10, 120)}
          ${fieldCard('机器人水平', 'botSkill', '0.3 较弱，0.95 很强（0.3-0.95）', 'number', 0.3, 0.95, '0.05')}
        </div>
        <div class="setting-actions">
          <button type="button" class="btn btn-ghost" data-role="reset">重新加载</button>
          <button type="submit" class="btn btn-primary">保存设置</button>
        </div>
      </div>
    </form>`;

  const form = content.querySelector('#settings-form');
  content.querySelector('[data-role="reset"]').onclick = () => loadTab();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const payload = {};
    const keys = [
      'siteName',
      'announcement',
      'startingPoints',
      'rewardEasy',
      'rewardMedium',
      'rewardHard',
      'rentRate',
      'startBonus',
      'defaultRounds',
      'defaultBots',
      'questionTime',
      'streakLength',
      'streakBonus',
      'botSkill',
      'eventRiskRate',
    ];
    for (const key of keys) payload[key] = fd.get(key);
    payload.enableEvents = !!fd.get('enableEvents');
    payload.streakEnabled = !!fd.get('streakEnabled');
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      const res = await api.put('/admin/settings', payload);
      store.meta.settings = {
        ...store.meta.settings,
        startingPoints: res.settings.startingPoints,
        defaultRounds: res.settings.defaultRounds,
        defaultBots: res.settings.defaultBots,
        questionTime: res.settings.questionTime,
        enableEvents: res.settings.enableEvents,
        rewards: {
          1: res.settings.rewardEasy,
          2: res.settings.rewardMedium,
          3: res.settings.rewardHard,
        },
      };
      store.meta.siteName = res.settings.siteName;
      store.meta.announcement = res.settings.announcement;
      toast('设置已保存，新游戏将使用新规则', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '保存设置';
    }
  };
}

/* =========================================================
   用户管理
   ========================================================= */
async function renderUsers(content) {
  content.innerHTML = `
    <div class="admin-head"><div><h2>用户管理</h2><p>查看玩家数据、调整年级与角色</p></div></div>
    <div class="admin-toolbar">
      <div class="filters"><input class="input" id="user-search" placeholder="搜索用户名或昵称…" value="${escapeHtml(usersQuery)}"></div>
      <button class="btn btn-soft btn-sm" data-role="user-search">搜索</button>
    </div>
    <div class="panel-box" style="padding:16px"><div id="user-table"><div class="loading-card"><div class="spinner"></div><span>加载用户…</span></div></div></div>`;

  const input = content.querySelector('#user-search');
  const doSearch = () => {
    usersQuery = input.value.trim();
    loadUserTable(content);
  };
  content.querySelector('[data-role="user-search"]').onclick = doSearch;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doSearch();
  });
  await loadUserTable(content);
}

async function loadUserTable(content) {
  const host = content.querySelector('#user-table');
  if (!host) return;
  host.innerHTML = `<div class="loading-card"><div class="spinner"></div><span>加载用户…</span></div>`;
  let data;
  try {
    data = await api.get(`/admin/users?q=${encodeURIComponent(usersQuery)}`);
  } catch (e) {
    host.innerHTML = `<div class="page-error">加载失败：${escapeHtml(e.message)}</div>`;
    return;
  }
  if (!data.users.length) {
    host.innerHTML = emptyState('👤', '没有找到用户', '换个关键词试试。');
    return;
  }
  host.innerHTML = `<div class="table-wrap"><table class="data-table">
    <thead><tr><th>用户</th><th>年级</th><th>角色</th><th>对局</th><th>胜场</th><th>最高分</th><th>正确率</th><th>最近登录</th><th>操作</th></tr></thead>
    <tbody>${data.users
      .map(
        (u) => `<tr>
          <td><div style="display:flex;align-items:center;gap:8px">
            <span class="avatar" style="width:34px;height:34px;border-radius:10px;font-size:19px">${escapeHtml(u.avatar)}</span>
            <div><b>${escapeHtml(u.display_name)}</b><div class="tiny muted">@${escapeHtml(u.username)}</div></div>
          </div></td>
          <td>${gradeLabel(u.grade)}</td>
          <td>${u.role === 'admin' ? '<span class="badge badge-orange">管理员</span>' : '<span class="badge">玩家</span>'}</td>
          <td>${u.games_played}</td>
          <td><b>${u.wins}</b></td>
          <td>${u.best_score}</td>
          <td>${u.accuracy == null ? '—' : u.accuracy + '%'}</td>
          <td class="tiny muted">${u.last_login ? formatDate(u.last_login) : '—'}</td>
          <td><div class="row-actions">
            <button class="btn btn-soft btn-sm" data-edit-user="${u.id}">编辑</button>
            <button class="btn btn-ghost btn-sm" data-reset="${u.id}">重置密码</button>
          </div></td>
        </tr>`
      )
      .join('')}</tbody>
  </table></div>`;

  host.querySelectorAll('[data-edit-user]').forEach((btn) => {
    btn.onclick = () => {
      const u = data.users.find((x) => String(x.id) === btn.dataset.editUser);
      openUserForm(u);
    };
  });
  host.querySelectorAll('[data-reset]').forEach((btn) => {
    btn.onclick = async () => {
      const u = data.users.find((x) => String(x.id) === btn.dataset.reset);
      const ok = await confirmDialog({
        title: '重置密码？',
        message: `将为「${u.display_name}」生成一个新的随机密码。`,
        confirmText: '重置',
        danger: true,
        icon: '🔑',
      });
      if (!ok) return;
      try {
        const res = await api.post(`/admin/users/${u.id}/reset-password`, {});
        openModal(
          `<div class="modal-head"><div><h3>密码已重置</h3><p>请把新密码交给 ${escapeHtml(
            u.display_name
          )}</p></div><button class="modal-close" data-close>✕</button></div>
          <div class="reset-password-box">新密码<b>${escapeHtml(res.password)}</b>建议登录后立即修改。</div>
          <div class="modal-actions">
            <button class="btn btn-ghost" data-copy>复制密码</button>
            <button class="btn btn-primary" data-close>知道啦</button>
          </div>`,
          { className: 'modal-small' }
        );
        document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => closeModal()));
        const copyBtn = document.querySelector('[data-copy]');
        if (copyBtn)
          copyBtn.onclick = async () => {
            try {
              await navigator.clipboard.writeText(res.password);
              toast('密码已复制', 'success');
            } catch {
              toast('复制失败，请手动记录', 'error');
            }
          };
      } catch (e) {
        toast(e.message, 'error');
      }
    };
  });
}

function openUserForm(u) {
  const { card } = openModal(
    `<div class="modal-head"><div><h3>编辑用户</h3><p>@${escapeHtml(u.username)}</p></div><button class="modal-close" data-close>✕</button></div>
    <form class="admin-form" id="user-form">
      <div class="field"><label>昵称</label><input class="input" name="displayName" value="${escapeHtml(
        u.display_name
      )}" maxlength="12" required></div>
      <div class="field-row">
        <div class="field"><label>年级</label><select class="select" name="grade">${store.meta.grades
          .map((g) => `<option value="${g}" ${g === u.grade ? 'selected' : ''}>${gradeLabel(g)}</option>`)
          .join('')}</select></div>
        <div class="field"><label>角色</label><select class="select" name="role">
          <option value="player" ${u.role === 'player' ? 'selected' : ''}>玩家</option>
          <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>管理员</option>
        </select></div>
      </div>
      <div class="json-hint">管理员可以进入后台管理题库、设置和用户。请至少保留一名管理员。</div>
    </form>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-close>取消</button>
      <button class="btn btn-primary" data-role="save-user">保存</button>
    </div>`,
    { className: 'modal-small' }
  );
  card.querySelectorAll('[data-close]').forEach((btn) => (btn.onclick = () => closeModal()));
  card.querySelector('[data-role="save-user"]').onclick = async (e) => {
    const form = card.querySelector('#user-form');
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await api.put(`/admin/users/${u.id}`, {
        displayName: String(fd.get('displayName') || '').trim(),
        grade: Number(fd.get('grade')),
        role: String(fd.get('role')),
      });
      toast('用户资料已更新', 'success');
      closeModal(true);
      if (activeTab === 'users') {
        const content = contentEl();
        if (content) loadUserTable(content);
      }
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  };
}

/* =========================================================
   对局记录
   ========================================================= */
async function renderGames(content) {
  content.innerHTML = `<div class="loading-card"><div class="spinner"></div><span>加载对局记录…</span></div>`;
  let data;
  try {
    data = await api.get('/admin/games');
  } catch (e) {
    content.innerHTML = `<div class="page-error">加载失败：${escapeHtml(e.message)}</div>`;
    return;
  }
  content.innerHTML = `
    <div class="admin-head"><div><h2>对局记录</h2><p>最近 50 局游戏，包含进行中与已结束的对局</p></div></div>
    <div class="panel-box" style="padding:16px">
      ${
        data.games.length
          ? `<div class="table-wrap"><table class="data-table">
              <thead><tr><th>ID</th><th>玩家</th><th>年级</th><th>地图</th><th>轮数</th><th>状态</th><th>总资产</th><th>排名</th><th>开始时间</th><th>结束时间</th></tr></thead>
              <tbody>${data.games
                .map(
                  (g) => `<tr>
                    <td>#${g.id}</td>
                    <td><div style="display:flex;align-items:center;gap:8px"><span class="avatar" style="width:30px;height:30px;border-radius:9px;font-size:17px">${escapeHtml(
                      g.avatar
                    )}</span><div><b>${escapeHtml(g.display_name)}</b><div class="tiny muted">@${escapeHtml(
                    g.username
                  )}</div></div></div></td>
                    <td>${gradeLabel(g.grade)}</td>
                    <td class="tiny">${g.map_name ? `🗺️ ${escapeHtml(g.map_name)}${g.map_size ? ` · ${g.map_size} 步` : ''}` : '—'}</td>
                    <td>${g.rounds ? g.rounds : '—'}</td>
                    <td>${statusBadge(g.status)}</td>
                    <td><b>${g.final_score}</b></td>
                    <td>${g.rank ? '第 ' + g.rank + ' 名' : '—'}</td>
                    <td class="tiny muted">${formatDate(g.created_at)}</td>
                    <td class="tiny muted">${g.finished_at ? formatDate(g.finished_at) : '—'}</td>
                  </tr>`
                )
                .join('')}</tbody>
            </table></div>`
          : emptyState('🎮', '还没有对局记录', '玩家开始游戏后，记录会出现在这里。')
      }
    </div>`;
}
