const SUBJECTS = {
  math: { key: 'math', name: '数学', icon: '🔢', color: '#4f7cff', soft: '#eaf0ff', desc: '数字与逻辑' },
  chinese: { key: 'chinese', name: '语文', icon: '📖', color: '#ff7a59', soft: '#fff0eb', desc: '汉字与阅读' },
  english: { key: 'english', name: '英语', icon: '🔤', color: '#16a97a', soft: '#e8fbf3', desc: '单词与表达' },
  science: { key: 'science', name: '科学', icon: '🔬', color: '#a06bff', soft: '#f4ecff', desc: '探索与发现' },
};

// 24 格环形棋盘。0 为起点，6 / 18 为宝箱角，12 为转盘角。
const BOARD = [
  { i: 0, name: '起点', type: 'start', icon: '🚩', color: '#ffc93c', price: 0 },
  { i: 1, name: '数字森林', type: 'property', subject: 'math', icon: '🌲', price: 80 },
  { i: 2, name: '幸运星', type: 'event', icon: '🍀', color: '#ffd166', price: 0 },
  { i: 3, name: '诗词阁', type: 'property', subject: 'chinese', icon: '🏮', price: 90 },
  { i: 4, name: '单词农场', type: 'property', subject: 'english', icon: '🐄', price: 80 },
  { i: 5, name: '实验室', type: 'property', subject: 'science', icon: '🧪', price: 100 },
  { i: 6, name: '知识宝箱', type: 'bonus', icon: '🎁', color: '#ffb703', price: 0 },
  { i: 7, name: '几何城堡', type: 'property', subject: 'math', icon: '🏰', price: 110 },
  { i: 8, name: '神秘事件', type: 'event', icon: '🌀', color: '#ffd166', price: 0 },
  { i: 9, name: '成语小镇', type: 'property', subject: 'chinese', icon: '🏘️', price: 100 },
  { i: 10, name: 'ABC车站', type: 'property', subject: 'english', icon: '🚉', price: 90 },
  { i: 11, name: '星空观测站', type: 'property', subject: 'science', icon: '🔭', price: 120 },
  { i: 12, name: '欢乐转盘', type: 'event', icon: '🎡', color: '#ffd166', price: 0 },
  { i: 13, name: '计算工厂', type: 'property', subject: 'math', icon: '⚙️', price: 120 },
  { i: 14, name: '阅读花园', type: 'property', subject: 'chinese', icon: '🌸', price: 110 },
  { i: 15, name: '语法车站', type: 'property', subject: 'english', icon: '🚌', price: 100 },
  { i: 16, name: '植物园', type: 'property', subject: 'science', icon: '🌿', price: 110 },
  { i: 17, name: '突发事件', type: 'event', icon: '⚡', color: '#ffd166', price: 0 },
  { i: 18, name: '休息站', type: 'bonus', icon: '🏖️', color: '#7ed957', price: 0 },
  { i: 19, name: '逻辑迷宫', type: 'property', subject: 'math', icon: '🧩', price: 130 },
  { i: 20, name: '汉字书院', type: 'property', subject: 'chinese', icon: '🏯', price: 130 },
  { i: 21, name: '口语广场', type: 'property', subject: 'english', icon: '🎤', price: 120 },
  { i: 22, name: '动物王国', type: 'property', subject: 'science', icon: '🦁', price: 130 },
  { i: 23, name: '作文天地', type: 'property', subject: 'chinese', icon: '✍️', price: 140 },
];

const AVATARS = ['🦊', '🐼', '🐰', '🐯', '🐸', '🐨', '🐵', '🦄', '🐧', '🐥'];
const PLAYER_COLORS = ['#ff7a59', '#4f7cff', '#16a97a', '#a06bff'];
const BOT_NAMES = ['小博士', '智多星', '小机灵', '学霸喵', '好奇宝宝', '知识豆'];

// 6 个内置 3D 角色：场景里会按 id 生成对应的低多边形小动物模型
const CHARACTERS = [
  { id: 'fox', name: '小狐狸', emoji: '🦊', color: '#f4903f', desc: '机灵又热心，跑起来像一阵风' },
  { id: 'panda', name: '小熊猫', emoji: '🐼', color: '#8a94a6', desc: '稳稳当当的答题小能手' },
  { id: 'rabbit', name: '小兔子', emoji: '🐰', color: '#ff8fb1', desc: '耳朵长长，反应超快' },
  { id: 'tiger', name: '小老虎', emoji: '🐯', color: '#ffb03e', desc: '勇敢冲在前，专挑难题做' },
  { id: 'frog', name: '小青蛙', emoji: '🐸', color: '#58c56b', desc: '一蹦一跳，池塘边的计算高手' },
  { id: 'penguin', name: '小企鹅', emoji: '🐧', color: '#3b4a63', desc: '摇摇摆摆，冷知识装满脑袋' },
];

const BONUS_TILES = {
  6: { points: 40, text: '打开知识宝箱，获得 40 积分！' },
  18: { points: 20, text: '在休息站喝了杯果汁，恢复精神，获得 20 积分！' },
};

const GRADES = [1, 2, 3, 4, 5, 6];
const DIFFICULTY_NAMES = { 1: '简单', 2: '中等', 3: '挑战' };

module.exports = {
  SUBJECTS,
  BOARD,
  AVATARS,
  CHARACTERS,
  PLAYER_COLORS,
  BOT_NAMES,
  BONUS_TILES,
  GRADES,
  DIFFICULTY_NAMES,
};
