const { db } = require('./db');

// 地图不再按固定格数，而是按“路径步数”生成随机闭环公路。
// 闭环路径位于方格网上，步数必须是偶数（网格图是二分图，不存在奇数长度的环）。
const STEP_MIN = 8;
// 200 步地图过大、地产过多，生成上限收在 150 步
const STEP_MAX = 150;
const STEP_DEFAULT = 50;
const STEP_PRESETS = [40, 60, 100, 150];

const LEVELS = [
  { level: 1, name: '小木屋', icon: '🏠', short: 'Lv.1' },
  { level: 2, name: '小洋房', icon: '🏡', short: 'Lv.2' },
  { level: 3, name: '高楼', icon: '🏢', short: 'Lv.3' },
  { level: 4, name: '城市地标', icon: '🏰', short: 'Lv.4' },
];
const MAX_LEVEL = 4;
const RENT_MULT = [0, 1, 1.8, 3, 4.5];
const UPGRADE_MULT = [0, 0, 0.8, 1.2, 1.6];

// ---------- 四类土地 ----------
// 每块路边空地都属于其中一类：地价、可建建筑、造价与租金都不同
const LAND_TYPES = {
  commercial: { key: 'commercial', name: '商业用地', short: '商业', icon: '🏪', color: '#ff7a59', soft: '#fff0eb', desc: '商铺林立，地价和租金都更高', priceMult: 1.3, rentMult: 1.2, buildMult: 1.15 },
  residential: { key: 'residential', name: '居民用地', short: '居民', icon: '🏠', color: '#4f7cff', soft: '#eaf0ff', desc: '人气街区，各项均衡稳定', priceMult: 1.0, rentMult: 1.0, buildMult: 1.0 },
  industrial: { key: 'industrial', name: '工业用地', short: '工业', icon: '🏭', color: '#7f8ba1', soft: '#f0f3f8', desc: '地价便宜，盖厂房收租划算', priceMult: 0.8, rentMult: 1.05, buildMult: 0.9 },
  education: { key: 'education', name: '教育用地', short: '教育', icon: '🎓', color: '#16a97a', soft: '#e8fbf3', desc: '书香之地，地价适中租金平稳', priceMult: 0.95, rentMult: 0.85, buildMult: 0.95 },
};
const LAND_KEYS = ['commercial', 'residential', 'industrial', 'education'];
// 各级建筑造价（相对地价），第 1 级是第一次盖房
const BUILD_COST_MULT = [0, 0.45, 0.7, 1.0, 1.35];
// 空地（level 0）也能收一点土地占用费
const LAND_RENT_RATE = 0.3;

// ---------- 各主题 × 土地类型的建筑名称（每种土地 4 级建筑） ----------
const THEME_BUILDINGS = {
  campus: {
    commercial: [{ name: '文具小铺', icon: '📎' }, { name: '校园超市', icon: '🛒' }, { name: '文创商店', icon: '🎁' }, { name: '校园商业街', icon: '🏬' }],
    residential: [{ name: '学生宿舍', icon: '🛏️' }, { name: '教师公寓', icon: '🏢' }, { name: '学者花园', icon: '🏡' }, { name: '校园社区', icon: '🏘️' }],
    industrial: [{ name: '手工工坊', icon: '🔧' }, { name: '创客车间', icon: '⚙️' }, { name: '科技工厂', icon: '🏭' }, { name: '智能制造中心', icon: '🏗️' }],
    education: [{ name: '快乐教室', icon: '📚' }, { name: '实验学堂', icon: '🔬' }, { name: '学院大楼', icon: '🏫' }, { name: '知识大学', icon: '🎓' }],
  },
  city: {
    commercial: [{ name: '街角小店', icon: '🛍️' }, { name: '购物中心', icon: '🏬' }, { name: '商业广场', icon: '🏙️' }, { name: '金融商圈', icon: '🏦' }],
    residential: [{ name: '阳光公寓', icon: '🏠' }, { name: '花园小区', icon: '🏡' }, { name: '滨江住宅', icon: '🏢' }, { name: '云端社区', icon: '🏘️' }],
    industrial: [{ name: '创业工坊', icon: '⚙️' }, { name: '物流仓库', icon: '📦' }, { name: '科技园区', icon: '🏭' }, { name: '智造基地', icon: '🏗️' }],
    education: [{ name: '社区学堂', icon: '📚' }, { name: '城市学院', icon: '🏫' }, { name: '科技大学', icon: '🎓' }, { name: '知识城', icon: '📖' }],
  },
  china: {
    commercial: [{ name: '老街铺子', icon: '🏮' }, { name: '集市广场', icon: '🛍️' }, { name: '商业古街', icon: '🏬' }, { name: '盛世商都', icon: '🏙️' }],
    residential: [{ name: '四合院', icon: '🏡' }, { name: '园林小院', icon: '🏯' }, { name: '古城民居', icon: '🏘️' }, { name: '山水人家', icon: '⛩️' }],
    industrial: [{ name: '陶窑工坊', icon: '🏺' }, { name: '织造坊', icon: '🧵' }, { name: '古法工场', icon: '⚙️' }, { name: '非遗工坊', icon: '🛠️' }],
    education: [{ name: '私塾', icon: '📜' }, { name: '书院', icon: '🏫' }, { name: '国学院', icon: '📖' }, { name: '翰林学府', icon: '🎓' }],
  },
  space: {
    commercial: [{ name: '星际小铺', icon: '🛒' }, { name: '太空集市', icon: '🛍️' }, { name: '银河商港', icon: '🌌' }, { name: '星际贸易站', icon: '🚀' }],
    residential: [{ name: '月球小屋', icon: '🌕' }, { name: '空间站宿舍', icon: '🛰️' }, { name: '火星社区', icon: '🪐' }, { name: '星际家园', icon: '🏘️' }],
    industrial: [{ name: '零件工坊', icon: '🔧' }, { name: '飞船工厂', icon: '🛠️' }, { name: '反物质车间', icon: '⚛️' }, { name: '星际造船厂', icon: '🏭' }],
    education: [{ name: '太空课堂', icon: '📚' }, { name: '宇航学院', icon: '🎓' }, { name: '星际学校', icon: '🏫' }, { name: '银河大学', icon: '🔭' }],
  },
  nature: {
    commercial: [{ name: '林间小铺', icon: '🌰' }, { name: '生态市集', icon: '🧺' }, { name: '自然商店', icon: '🛍️' }, { name: '森林集市', icon: '🌲' }],
    residential: [{ name: '树屋', icon: '🏡' }, { name: '木屋营地', icon: '🛖' }, { name: '湖畔小屋', icon: '🏠' }, { name: '林间社区', icon: '🌳' }],
    industrial: [{ name: '蜂蜜工坊', icon: '🍯' }, { name: '木工作坊', icon: '🪵' }, { name: '生态加工厂', icon: '⚙️' }, { name: '绿色能源站', icon: '🌱' }],
    education: [{ name: '自然课堂', icon: '🍃' }, { name: '生态学堂', icon: '📖' }, { name: '森林学院', icon: '🌲' }, { name: '自然博物馆', icon: '🦋' }],
  },
  food: {
    commercial: [{ name: '小吃摊', icon: '🥟' }, { name: '美食铺', icon: '🍜' }, { name: '景观餐厅', icon: '🍽️' }, { name: '美食广场', icon: '🍱' }],
    residential: [{ name: '温馨小屋', icon: '🏠' }, { name: '甜品公寓', icon: '🍰' }, { name: '面包楼', icon: '🥐' }, { name: '美食社区', icon: '🏘️' }],
    industrial: [{ name: '面团工坊', icon: '🥖' }, { name: '中央厨房', icon: '🍳' }, { name: '食品工厂', icon: '🏭' }, { name: '冷链基地', icon: '🧊' }],
    education: [{ name: '烹饪课堂', icon: '🍳' }, { name: '美食学堂', icon: '📖' }, { name: '厨艺学院', icon: '🎓' }, { name: '美食博物馆', icon: '🍜' }],
  },
  transport: {
    commercial: [{ name: '站前小店', icon: '🧃' }, { name: '便利店', icon: '🏪' }, { name: '车站商场', icon: '🛍️' }, { name: '枢纽商业城', icon: '🏬' }],
    residential: [{ name: '铁路宿舍', icon: '🏠' }, { name: '司机公寓', icon: '🛏️' }, { name: '站前小区', icon: '🏢' }, { name: '枢纽社区', icon: '🏘️' }],
    industrial: [{ name: '维修车间', icon: '🔧' }, { name: '车辆工厂', icon: '🚌' }, { name: '货运基地', icon: '📦' }, { name: '重工制造中心', icon: '🏭' }],
    education: [{ name: '驾驶课堂', icon: '🚗' }, { name: '交通学堂', icon: '📖' }, { name: '铁路学院', icon: '🚄' }, { name: '交通博物馆', icon: '🚉' }],
  },
  sports: {
    commercial: [{ name: '运动小铺', icon: '🎽' }, { name: '体育用品店', icon: '🏅' }, { name: '健身商城', icon: '🛒' }, { name: '运动商业街', icon: '🏟️' }],
    residential: [{ name: '运动员宿舍', icon: '🛏️' }, { name: '球迷公寓', icon: '🏠' }, { name: '健身社区', icon: '🏘️' }, { name: '冠军小区', icon: '🥇' }],
    industrial: [{ name: '器材工坊', icon: '🏓' }, { name: '球衣工坊', icon: '👕' }, { name: '运动装备厂', icon: '🏭' }, { name: '体育制造中心', icon: '⚙️' }],
    education: [{ name: '训练课堂', icon: '🏃' }, { name: '体育学堂', icon: '📖' }, { name: '运动学院', icon: '🎓' }, { name: '冠军训练营', icon: '🏆' }],
  },
  art: {
    commercial: [{ name: '文创小店', icon: '🎁' }, { name: '艺术商店', icon: '🖼️' }, { name: '画廊街', icon: '🎨' }, { name: '艺术市集', icon: '🎪' }],
    residential: [{ name: '画家小屋', icon: '🎨' }, { name: '音乐公寓', icon: '🎼' }, { name: '艺术社区', icon: '🏘️' }, { name: '创意住宅', icon: '🌈' }],
    industrial: [{ name: '陶艺工坊', icon: '🏺' }, { name: '印刷车间', icon: '🖨️' }, { name: '道具工厂', icon: '🎭' }, { name: '影视基地', icon: '🎬' }],
    education: [{ name: '美术课堂', icon: '🖌️' }, { name: '音乐学堂', icon: '🎵' }, { name: '艺术学院', icon: '🎓' }, { name: '艺术大学', icon: '🎭' }],
  },
  ocean: {
    commercial: [{ name: '海边小铺', icon: '🐚' }, { name: '海鲜商店', icon: '🦐' }, { name: '码头集市', icon: '⚓' }, { name: '海洋商港', icon: '🛳️' }],
    residential: [{ name: '海边小屋', icon: '🏖️' }, { name: '珊瑚公寓', icon: '🐠' }, { name: '灯塔民宿', icon: '🗼' }, { name: '海岛社区', icon: '🏝️' }],
    industrial: [{ name: '珍珠工坊', icon: '🦪' }, { name: '海盐作坊', icon: '🧂' }, { name: '水产品工厂', icon: '🐟' }, { name: '潮汐电站', icon: '🌊' }],
    education: [{ name: '海洋课堂', icon: '🐬' }, { name: '珊瑚学堂', icon: '📖' }, { name: '海事学院', icon: '⚓' }, { name: '海洋博物馆', icon: '🐋' }],
  },
  fantasy: {
    commercial: [{ name: '糖果小铺', icon: '🍬' }, { name: '魔法商店', icon: '🔮' }, { name: '精灵集市', icon: '🧚' }, { name: '童话商业街', icon: '🏰' }],
    residential: [{ name: '蘑菇屋', icon: '🍄' }, { name: '树洞小屋', icon: '🏡' }, { name: '云朵公寓', icon: '☁️' }, { name: '童话社区', icon: '🌈' }],
    industrial: [{ name: '姜饼工坊', icon: '🍪' }, { name: '玩具车间', icon: '🧸' }, { name: '魔法工厂', icon: '✨' }, { name: '巨龙锻造厂', icon: '🐉' }],
    education: [{ name: '魔法课堂', icon: '🪄' }, { name: '巫师学堂', icon: '📖' }, { name: '精灵学院', icon: '🧚' }, { name: '魔法大学', icon: '🏰' }],
  },
  future: {
    commercial: [{ name: '无人小店', icon: '🤖' }, { name: '全息商城', icon: '🛒' }, { name: '智能商业街', icon: '🌐' }, { name: '未来商业城', icon: '🏙️' }],
    residential: [{ name: '智能公寓', icon: '🏠' }, { name: '悬浮住宅', icon: '🛸' }, { name: '云端社区', icon: '☁️' }, { name: '未来家园', icon: '🏘️' }],
    industrial: [{ name: '3D打印坊', icon: '🖨️' }, { name: '机器人车间', icon: '🤖' }, { name: '智能工厂', icon: '🏭' }, { name: '量子制造中心', icon: '⚛️' }],
    education: [{ name: '编程课堂', icon: '💻' }, { name: '未来学堂', icon: '📖' }, { name: '人工智能学院', icon: '🎓' }, { name: '未来大学', icon: '🚀' }],
  },
};

const THEMES = [
  {
    key: 'campus',
    name: '校园知识',
    icon: '🎓',
    color: '#4f7cff',
    priceFactor: 0.9,
    desc: '把熟悉的校园角落变成知识地产',
    icons: ['🏫', '📚', '🔬', '🏀', '🎨', '🧪'],
    names: [
      '教学楼', '图书馆', '实验楼', '体育馆', '音乐教室', '美术教室', '科学馆', '天文台',
      '计算机房', '语言教室', '大操场', '食堂', '宿舍楼', '校史馆', '植物园', '小剧场',
      '广播站', '创客空间', '书法教室', '舞蹈房', '乒乓球室', '篮球场', '足球场', '游泳馆',
      '心理咨询室', '医务室', '文具店', '校园书店', '咖啡角', '毕业广场', '校门', '钟楼',
      '荣誉墙', '机器人社团', '辩论社', '合唱团', '管乐队', '文学社', '数学角', '英语角',
    ],
  },
  {
    key: 'city',
    name: '城市大亨',
    icon: '🏙️',
    color: '#ff7a59',
    priceFactor: 1.3,
    desc: '高楼林立的现代都市地产',
    icons: ['🏢', '🏬', '🏙️', '🏨', '🎡', '🏦'],
    names: [
      '金融中心', '中央公园', '时代广场', '星光影院', '云端酒店', '购物中心', '地铁枢纽', '科技园区',
      '艺术中心', '滨江公寓', '空中花园', '城市图书馆', '音乐厅', '海洋馆', '体育公园', '儿童乐园',
      '美食广场', '商业步行街', '火车站', '电视塔', '博物馆', '大学城', '中心医院', '银行大楼',
      '邮政大楼', '大剧院', '室内滑雪场', '植物园', '动物园', '水族馆', '天文馆', '会展中心',
      '创业基地', '老城街区', '钟楼广场', '摩天轮', '滨湖别墅', '湖畔小区', '阳光广场', '市民中心',
    ],
  },
  {
    key: 'china',
    name: '中华名城',
    icon: '🏯',
    color: '#e4572e',
    priceFactor: 1.1,
    desc: '走遍祖国的大好河山与名胜古迹',
    icons: ['🏯', '⛩️', '🏔️', '🌊', '🏛️', '🗼'],
    names: [
      '北京故宫', '万里长城', '杭州西湖', '上海外滩', '秦兵马俑', '安徽黄山', '桂林山水', '布达拉宫',
      '丽江古城', '平遥古城', '厦门鼓浪屿', '张家界', '九寨沟', '苏州园林', '泰山', '峨眉山',
      '都江堰', '莫高窟', '黄鹤楼', '滕王阁', '岳阳楼', '秦淮河', '宽窄巷子', '西安回民街',
      '重庆洪崖洞', '澳门大三巴', '台湾日月潭', '阿里山', '海南天涯海角', '西双版纳', '呼伦贝尔草原', '哈尔滨冰雪城',
      '青岛栈桥', '洛阳牡丹园', '开封府', '曲阜孔庙', '武夷山', '雁荡山', '青海湖', '敦煌月牙泉',
    ],
  },
  {
    key: 'space',
    name: '星际探索',
    icon: '🚀',
    color: '#6f5bff',
    priceFactor: 1.25,
    desc: '从月球基地到银河港口的太空地产',
    icons: ['🚀', '🛰️', '🌕', '🪐', '⭐', '🔭'],
    names: [
      '火箭发射场', '空间站', '月球基地', '火星营地', '土星环', '木星风暴', '银河港口', '星际航线',
      '太空农场', '陨石矿区', '天文望远镜', '黑洞观测站', '太阳帆船', '外星集市', '量子实验室', '机器人工厂',
      '冷冻休眠舱', '曲速引擎', '星图导航台', '小行星带', '彗星补给站', '卫星控制中心', '太空电梯', '星际学校',
      '宇航员训练营', '月球车维修站', '火星温室', '土卫六基地', '深空信号塔', '太空酒店', '星际法院', '银河银行',
      '反物质仓库', '太空码头', '星际邮局', '星尘农场', '日冕电站', '太空博物馆', '宇宙图书馆', '星云观景台',
    ],
  },
  {
    key: 'nature',
    name: '自然秘境',
    icon: '🌿',
    color: '#16a97a',
    priceFactor: 1,
    desc: '森林、海洋与山川组成的自然乐园',
    icons: ['🌲', '🌺', '🦋', '🏔️', '🌊', '🐼'],
    names: [
      '热带雨林', '珊瑚礁', '红树林', '大草原', '雪山之巅', '火山口', '冰川峡谷', '沙漠绿洲',
      '瀑布群', '溶洞奇观', '湿地公园', '高山草甸', '竹海', '樱花谷', '枫叶林', '薰衣草田',
      '向日葵花海', '云雾茶园', '梯田', '观鸟台', '蝴蝶谷', '萤火虫森林', '千年古树', '峡谷吊桥',
      '溪流营地', '生态农场', '蜜蜂庄园', '蘑菇森林', '苔藓石林', '风车草原', '星空营地', '野生鹿苑',
      '熊猫竹林', '海豚湾', '鲸鱼海域', '企鹅岛', '北极苔原', '沙漠胡杨林', '云海观景台', '温泉谷',
    ],
  },
  {
    key: 'food',
    name: '美食街区',
    icon: '🍜',
    color: '#f2994a',
    priceFactor: 0.95,
    desc: '香气扑鼻的小吃街与甜品店',
    icons: ['🍜', '🍰', '🍕', '🍣', '🧋', '🍦'],
    names: [
      '小笼包铺', '牛肉面馆', '北京烤鸭店', '火锅城', '甜品屋', '奶茶站', '冰淇淋车', '寿司店',
      '披萨工坊', '汉堡餐厅', '咖啡屋', '面包房', '饺子馆', '烧烤摊', '糖葫芦铺', '麻辣烫',
      '臭豆腐店', '煎饼果子摊', '豆花店', '汤圆铺', '粽子坊', '月饼工坊', '巧克力店', '蛋糕城堡',
      '水果超市', '海鲜市场', '农场餐厅', '素食馆', '星级餐厅', '夜市小吃街', '老字号茶楼', '鲜榨果汁吧',
      '爆米花店', '棉花糖摊', '关东煮车', '拉面馆', '咖喱屋', '泰餐小馆', '意面餐厅', '自助餐厅',
    ],
  },
  {
    key: 'transport',
    name: '交通枢纽',
    icon: '🚄',
    color: '#3d8bfd',
    priceFactor: 1.1,
    desc: '高铁、机场与港口串起的城市动脉',
    icons: ['🚄', '✈️', '🚢', '🚇', '🚌', '🚲'],
    names: [
      '高铁站', '国际机场', '地铁换乘站', '公交总站', '港口码头', '跨海大桥', '高速公路', '海底隧道',
      '立交桥', '火车站', '长途汽车站', '自行车驿站', '有轨电车站', '轻轨站', '轮渡码头', '货运中心',
      '物流园', '直升机坪', '出租车调度站', '加油站', '充电站', '停车场', '收费站', '高速服务区',
      '海边灯塔', '运河船闸', '索道站', '高山缆车站', '滑翔机场', '热气球港', '水下隧道', '环形公路',
      '中央车站', '航空博物馆', '交通指挥中心', '铁路博物馆', '城市航站楼', '无人驾驶站', '共享单车站', '太空港',
    ],
  },
  {
    key: 'sports',
    name: '运动天地',
    icon: '⚽',
    color: '#00a878',
    priceFactor: 1,
    desc: '球场、冰场与极限运动公园',
    icons: ['⚽', '🏀', '🏊', '⛷️', '🏸', '🏓'],
    names: [
      '足球场', '篮球馆', '游泳馆', '田径场', '羽毛球馆', '乒乓球室', '网球场', '棒球场',
      '滑冰场', '滑雪场', '攀岩馆', '体操馆', '击剑馆', '射箭场', '赛车场', '马术场',
      '高尔夫球场', '沙滩排球场', '皮划艇码头', '潜水中心', '拳击馆', '武术馆', '舞蹈室', '瑜伽馆',
      '健身房', '极限运动公园', '轮滑场', '电竞馆', '台球厅', '保龄球馆', '蹦床公园', '迷宫跑道',
      '自行车赛道', '马拉松起点', '奥运村', '体育博物馆', '球迷广场', '训练基地', '冲浪海滩', '龙舟码头',
    ],
  },
  {
    key: 'art',
    name: '艺术殿堂',
    icon: '🎨',
    color: '#a06bff',
    priceFactor: 1.05,
    desc: '美术馆、剧院与创意工作室',
    icons: ['🎨', '🎭', '🎼', '🎬', '🖌️', '🎪'],
    names: [
      '美术馆', '音乐厅', '大剧院', '歌剧院', '电影制片厂', '摄影棚', '动漫工作室', '漫画书店',
      '陶艺工坊', '雕塑公园', '书法馆', '国画院', '芭蕾舞团', '交响乐团', '爵士酒吧', '民乐坊',
      '戏剧院', '木偶剧场', '魔术剧场', '马戏团', '时装秀场', '设计中心', '创意市集', '手工艺街',
      '玻璃艺术馆', '灯光艺术馆', '涂鸦墙', '音乐广场', '录音棚', '舞蹈剧场', '诗歌书店', '古籍修复所',
      '美术馆分馆', '儿童艺术中心', '街头舞台', '艺术学校', '画廊', '文创园', '博物馆商店', '露天剧场',
    ],
  },
  {
    key: 'ocean',
    name: '海洋世界',
    icon: '🌊',
    color: '#0e9fd8',
    priceFactor: 1.15,
    desc: '珊瑚城堡、海底城市与鲸鱼港湾',
    icons: ['🌊', '🐬', '🐋', '🐠', '🐙', '🦀'],
    names: [
      '珊瑚城堡', '海豚湾', '鲸鱼港', '章鱼花园', '水母宫', '海马牧场', '鲨鱼海峡', '海龟沙滩',
      '深海热泉', '沉船宝藏', '海底隧道', '海藻森林', '珍珠养殖场', '灯塔小岛', '渔人码头', '海盗湾',
      '极地冰川', '企鹅海岸', '海豹礁', '蓝鲸观测站', '海洋牧场', '潮汐电站', '海底城市', '潜水基地',
      '冲浪学校', '帆船俱乐部', '沙滩浴场', '海鲜市场', '海洋博物馆', '水族馆', '海盐工坊', '贝壳集市',
      '海星浅滩', '海葵花园', '海底邮局', '海洋图书馆', '海洋救援站', '海豚表演馆', '深海潜水艇', '海洋研究所',
    ],
  },
  {
    key: 'fantasy',
    name: '童话王国',
    icon: '🏰',
    color: '#ff5fa2',
    priceFactor: 1.1,
    desc: '糖果城堡、精灵森林与魔法学院',
    icons: ['🏰', '🧚', '🦄', '🐉', '🍄', '✨'],
    names: [
      '糖果城堡', '蘑菇村', '精灵森林', '巨龙山谷', '独角兽花园', '魔法学院', '巫师塔', '矮人矿洞',
      '美人鱼海湾', '巨人花园', '狐狸酒馆', '兔子洞', '时间钟楼', '彩虹桥', '星星湖', '月光剧场',
      '会飞的房子', '魔法集市', '水晶洞窟', '秘密花园', '童话火车站', '云朵农场', '姜饼屋', '玩具工厂',
      '旋转木马', '摩天轮', '小矮人矿车', '魔法图书馆', '巨龙宝藏', '仙女喷泉', '梦境入口', '南瓜马车行',
      '白雪公主小屋', '小红帽森林', '三只小猪砖房', '阿拉丁飞毯店', '彼得潘岛', '绿野仙踪大道', '爱丽丝迷宫', '国王城堡',
    ],
  },
  {
    key: 'future',
    name: '未来科技',
    icon: '🤖',
    color: '#00b8a9',
    priceFactor: 1.35,
    desc: '飞行汽车、机器人与未来城市',
    icons: ['🤖', '🛸', '⚡', '🧬', '🔮', '🚄'],
    names: [
      '悬浮车道', '智能家居城', '机器人学院', '量子计算机', '全息影院', '无人超市', '飞行汽车港', '3D打印工坊',
      '虚拟现实馆', '脑机接口中心', '新能源电站', '智慧农场', '太空电梯', '海底城市', '空中花园', '磁悬浮列车',
      '智能医院', '数字银行', '云端数据中心', '无人机基地', '仿生动物园', '人工智能岛', '纳米实验室', '基因花园',
      '清洁能源塔', '智能物流港', '自动驾驶测试场', '元宇宙广场', '全息演唱会', '未来学校', '生态穹顶', '城市大脑',
      '智能图书馆', '机器人餐厅', '太阳能公路', '潮汐发电站', '风力农场', '氢能基地', '深空通信站', '月球工厂',
    ],
  },
];

const THEME_MAP = Object.fromEntries(THEMES.map((t) => [t.key, t]));
const SUBJECTS = ['math', 'chinese', 'english', 'science'];

const EVENT_NAMES = [
  { name: '幸运星', icon: '🍀' },
  { name: '神秘事件', icon: '🌀' },
  { name: '欢乐转盘', icon: '🎡' },
  { name: '意外惊喜', icon: '⚡' },
  { name: '机会路口', icon: '🎲' },
  { name: '时空裂缝', icon: '✨' },
];
const BONUS_NAMES = [
  { name: '知识宝箱', icon: '🎁' },
  { name: '休息站', icon: '🏖️' },
  { name: '能量补给', icon: '🔋' },
  { name: '星光礼盒', icon: '🌟' },
  { name: '免费果汁', icon: '🧃' },
  { name: '智慧泉水', icon: '⛲' },
];

// ---------- 随机拐弯闭环路径 ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cycleGridKey(cell) {
  return `${cell.x},${cell.y}`;
}

const GRID_NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function clearOfNeighbours(cell, occupied, exempt) {
  for (const [dx, dy] of GRID_NEIGHBOURS) {
    const key = `${cell.x + dx},${cell.y + dy}`;
    if (occupied.has(key) && !exempt.has(key)) return false;
  }
  return true;
}

// 从一个 2x2 小环出发，不断把某条边替换成向外/向内的两格凸起，
// 每次增加 2 格，直到正好 n 格；天然保持简单闭环、首尾相连。
function generateCyclePath(n, seed) {
  const count = Number(n);
  if (!Number.isFinite(count) || count < 4) return [];
  if (count % 2 !== 0) return rectangularRing(count);

  for (let attempt = 0; attempt < 80; attempt++) {
    const rand = mulberry32(((seed >>> 0) ^ Math.imul(attempt + 1, 0x9e3779b9)) >>> 0);
    const cycle = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    const occupied = new Set(cycle.map(cycleGridKey));
    let stuck = false;

    while (cycle.length < count) {
      const candidates = [];
      for (let i = 0; i < cycle.length; i++) {
        const a = cycle[i];
        const b = cycle[(i + 1) % cycle.length];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (Math.abs(dx) + Math.abs(dy) !== 1) continue;
        const px = -dy;
        const py = dx;
        for (const sign of [1, -1]) {
          const p = { x: a.x + px * sign, y: a.y + py * sign };
          const q = { x: b.x + px * sign, y: b.y + py * sign };
          if (occupied.has(cycleGridKey(p)) || occupied.has(cycleGridKey(q))) continue;
          // 新格子不能贴到其它路径段，保证路线像蛇形一样留出空隙
          const exempt = new Set([cycleGridKey(a), cycleGridKey(b), cycleGridKey(p), cycleGridKey(q)]);
          if (!clearOfNeighbours(p, occupied, exempt)) continue;
          if (!clearOfNeighbours(q, occupied, exempt)) continue;
          candidates.push({ index: i, p, q });
        }
      }
      if (!candidates.length) {
        stuck = true;
        break;
      }
      const pick = candidates[Math.floor(rand() * candidates.length)];
      cycle.splice(pick.index + 1, 0, pick.p, pick.q);
      occupied.add(cycleGridKey(pick.p));
      occupied.add(cycleGridKey(pick.q));
    }

    if (!stuck && cycle.length === count) return normalizeCycle(cycle);
  }
  return rectangularRing(count);
}

function normalizeCycle(cycle) {
  const minX = Math.min(...cycle.map((c) => c.x));
  const minY = Math.min(...cycle.map((c) => c.y));
  const shifted = cycle.map((c) => ({ x: c.x - minX, y: c.y - minY }));
  const maxY = Math.max(...shifted.map((c) => c.y));
  const centerX = (Math.min(...shifted.map((c) => c.x)) + Math.max(...shifted.map((c) => c.x))) / 2;
  let startIndex = 0;
  let bestScore = Infinity;
  shifted.forEach((c, i) => {
    if (c.y !== maxY) return;
    const score = Math.abs(c.x - centerX);
    if (score < bestScore) {
      bestScore = score;
      startIndex = i;
    }
  });
  return shifted.slice(startIndex).concat(shifted.slice(0, startIndex));
}

// 极少数生成失败时退回矩形环，保证地图永远可用
function rectangularRing(n) {
  const count = Math.max(4, Math.round(Number(n) || 4));
  const width = Math.max(2, Math.round(count / 4));
  const height = Math.max(2, Math.ceil(count / 2) - width + 2);
  const cells = [];
  for (let x = 0; x < width; x++) cells.push({ x, y: 0 });
  for (let y = 1; y < height; y++) cells.push({ x: width - 1, y });
  for (let x = width - 2; x >= 0; x--) cells.push({ x, y: height - 1 });
  for (let y = height - 2; y > 0; y--) cells.push({ x: 0, y });
  return cells.length === count ? cells : cells.slice(0, count);
}

// ---------- 公路模式：随机闭环路径 ----------
// 公路按“路径步数”生成：从一个 2x2 小环不断向外/向内咬合生长，
// 保持简单闭环、首尾相连、路径之间留出街区空隙，形状每次随机。
const HIGHWAY_LAYOUT_VERSION = 3;
const HIGHWAY_DIMS = {
  50: [10, 5],
  100: [10, 10],
  200: [20, 10],
};

function highwayDimsFor(n) {
  if (HIGHWAY_DIMS[n]) return HIGHWAY_DIMS[n];
  const cols = Math.max(2, Math.round(Math.sqrt(n * 1.6)));
  const rows = Math.max(2, Math.ceil(n / cols));
  return [cols, rows];
}

// 生成恰好覆盖 cols x rows 所有格子的哈密顿闭环。
// rows 为偶数时保留最左一列作为回程车道；rows 为奇数（cols 为偶数）时保留最上一行。
function generateHighwayPath(n, dims) {
  const count = Number(n);
  if (!Number.isFinite(count) || count < 4) return [];
  const [cols, rows] = dims || highwayDimsFor(count);
  if (cols * rows !== count || cols < 2 || rows < 2) return generateCyclePath(count, 1);

  const cells = [];
  if (rows % 2 === 0) {
    cells.push({ x: 0, y: 0 });
    for (let y = 0; y < rows; y++) {
      for (let k = 1; k < cols; k++) {
        cells.push({ x: y % 2 === 0 ? k : cols - k, y });
      }
    }
    cells.push({ x: 0, y: rows - 1 });
    for (let y = rows - 2; y >= 1; y--) cells.push({ x: 0, y });
  } else if (cols % 2 === 0) {
    cells.push({ x: 0, y: 0 });
    for (let y = 1; y < rows; y++) cells.push({ x: 0, y });
    for (let x = 1; x < cols; x++) {
      if (x % 2 === 1) {
        for (let y = rows - 1; y >= 1; y--) cells.push({ x, y });
      } else {
        for (let y = 1; y < rows; y++) cells.push({ x, y });
      }
    }
    for (let x = cols - 1; x >= 1; x--) cells.push({ x, y: 0 });
  } else {
    return generateCyclePath(count, 1);
  }
  return cells.length === count ? cells : generateCyclePath(count, 1);
}

function cellsAdjacent(a, b) {
  return !!a && !!b && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
}

function isContinuousLoop(cells) {
  if (!Array.isArray(cells) || cells.length < 4) return false;
  const keys = new Set(cells.map(cycleGridKey));
  if (keys.size !== cells.length) return false;
  for (let i = 0; i < cells.length; i++) {
    if (!cellsAdjacent(cells[i], cells[(i + 1) % cells.length])) return false;
  }
  return true;
}

function normalizeSteps(value) {
  let n = parseInt(value, 10);
  if (!Number.isFinite(n)) n = STEP_DEFAULT;
  if (n % 2 !== 0) n += 1;
  return Math.min(STEP_MAX, Math.max(STEP_MIN, n));
}

function randomLayoutSeed() {
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

function applyLayout(tiles, seed) {
  if (!Array.isArray(tiles) || tiles.length < 4) return tiles;
  const n = tiles.length;
  // 网格闭环只能是偶数长度；奇数长度的数据退回矩形环兜底
  if (n % 2 !== 0) {
    const ring = rectangularRing(n);
    return tiles.map((tile, i) => ({ ...tile, gx: ring[i].x, gy: ring[i].y }));
  }
  const path = generateCyclePath(n, seed === undefined ? randomLayoutSeed() : seed);
  return tiles.map((tile, i) => {
    const cell = path[i] || { x: i, y: 0 };
    return { ...tile, gx: cell.x, gy: cell.y };
  });
}

function hasLayout(tiles) {
  return (
    Array.isArray(tiles) &&
    tiles.length > 0 &&
    tiles.every((t) => Number.isFinite(t.gx) && Number.isFinite(t.gy))
  );
}

function migrateMapLayouts() {
  const rows = db.prepare('SELECT id, name, tiles, builtin, layout_version FROM maps').all();
  let changed = 0;
  for (const row of rows) {
    const tiles = safeTiles(row.tiles);
    if (!tiles.length) continue;
    const cells = tiles.map((t) => ({ x: Number(t.gx), y: Number(t.gy) }));
    const upToDate =
      Number(row.layout_version) === HIGHWAY_LAYOUT_VERSION && hasLayout(tiles) && isContinuousLoop(cells);
    if (upToDate) continue;
    const next = applyLayout(tiles);
    // 内置地图旧命名里的「格」统一改成「步」
    const nextName = row.builtin ? String(row.name).replace(/(\d+)\s*格/g, '$1 步') : row.name;
    db.prepare(
      "UPDATE maps SET name = ?, tiles = ?, layout_version = ?, updated_at = datetime('now','localtime') WHERE id = ?"
    ).run(nextName, JSON.stringify(next), HIGHWAY_LAYOUT_VERSION, row.id);
    changed++;
  }
  return changed;
}

function roundTo5(value) {
  return Math.round(Number(value) / 5) * 5;
}

function landOf(tile) {
  return LAND_TYPES[tile && tile.landType] || LAND_TYPES.residential;
}

function rentFor(tile, level, settings) {
  const land = landOf(tile);
  const rate = Number((settings && settings.rentRate) || 0.3);
  const base = Math.max(10, roundTo5(Number(tile.price || 0) * rate * land.rentMult));
  const lv = Math.max(0, Math.min(MAX_LEVEL, Number(level) || 0));
  if (lv === 0) return Math.max(5, roundTo5(base * LAND_RENT_RATE));
  return Math.max(10, roundTo5(base * RENT_MULT[lv]));
}

function buildCost(tile, nextLevel) {
  const land = landOf(tile);
  const lv = Math.max(1, Math.min(MAX_LEVEL, Number(nextLevel) || 1));
  const mult = BUILD_COST_MULT[lv];
  return Math.max(10, roundTo5((Number(tile.price || 0) * mult * land.buildMult) / 5) * 5);
}

// 兼容旧接口名：升级费用 = 盖房/升级造价
function upgradeCost(tile, nextLevel) {
  return buildCost(tile, nextLevel);
}

// 土地 0 级（空地）+ 4 级建筑的完整等级表
function landLevels(tile, settings) {
  const buildings = Array.isArray(tile.buildings) ? tile.buildings : [];
  return [
    { level: 0, name: '空地', icon: '🌱', cost: 0, rent: rentFor(tile, 0, settings) },
    ...buildings.map((b) => ({
      level: b.level,
      name: b.name,
      icon: b.icon,
      cost: b.cost,
      rent: rentFor(tile, b.level, settings),
    })),
  ];
}

function rentTable(tile, settings) {
  return landLevels(tile, settings);
}

// ---------- 土地类型与建筑解析 ----------
// 土地数据版本：调整分配规则后 +1，迁移时会重算存量地图
const LAND_VERSION = 2;
// 每类土地有 5 种建筑外观，地产格生成时随机分配其中一种
const BUILDING_VARIANTS = 5;
// 按格子序号确定性地分配土地类型：任意连续 4 个格子覆盖全部 4 类
function landTypeFor(index, themeKey = '') {
  const i = Number(index) || 0;
  const seed = String(themeKey || '').length;
  return LAND_KEYS[(Math.floor(i * 7) + seed) % LAND_KEYS.length];
}

// 同一张地图里每块地的建筑外观随机但固定，重开/刷新都不会变
function variantFor(index, themeKey = '', landType = '') {
  const i = Math.max(0, Number(index) || 0);
  const themeSeed = String(themeKey || '').split('').reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  const landSeed = Math.max(0, LAND_KEYS.indexOf(landType));
  return (i * 3 + themeSeed + landSeed * 2) % BUILDING_VARIANTS;
}

function buildingsFor(themeKey, landType) {
  const set = THEME_BUILDINGS[themeKey] || THEME_BUILDINGS.city;
  const list = set[landType] || set.residential;
  return list.slice(0, MAX_LEVEL).map((b, i) => ({ level: i + 1, name: b.name, icon: b.icon }));
}

// 给地产格补齐土地类型与建筑（老数据兼容，幂等）
function ensureTileLand(tile, themeKey) {
  if (!tile || tile.type !== 'property') return tile;
  const landType = LAND_TYPES[tile.landType] && tile.landVersion === LAND_VERSION ? tile.landType : landTypeFor(tile.i || 0, themeKey);
  const land = LAND_TYPES[landType];
  const variant = tile.landVersion === LAND_VERSION && Number.isInteger(tile.buildingVariant)
    ? tile.buildingVariant % BUILDING_VARIANTS
    : variantFor(tile.i || 0, themeKey, landType);
  if (
    tile.landVersion === LAND_VERSION &&
    tile.landType === landType &&
    Number.isInteger(tile.buildingVariant) &&
    Array.isArray(tile.buildings) &&
    tile.buildings.length >= MAX_LEVEL
  ) {
    return tile;
  }
  return {
    ...tile,
    name: land.name,
    icon: land.icon,
    landType,
    landVersion: LAND_VERSION,
    landName: land.name,
    buildingVariant: variant,
    buildings: buildingsFor(themeKey, landType),
  };
}

function ensureTilesLands(tiles, themeKey) {
  if (!Array.isArray(tiles)) return tiles;
  return tiles.map((tile) => ensureTileLand(tile, themeKey));
}

// 在相邻地块之间插入一块不能购买的路边空地：每个格子都算一步，掷几点就走几块地
function expandBoardWithGaps(tiles) {
  if (!Array.isArray(tiles) || tiles.length < 4) return tiles;
  if (!tiles.every((t) => Number.isFinite(Number(t.gx)) && Number.isFinite(Number(t.gy)))) return tiles;
  const n = tiles.length;
  const board = [];
  for (let i = 0; i < n; i++) {
    const tile = tiles[i];
    const next = tiles[(i + 1) % n];
    board.push({ ...tile, i: board.length });
    board.push({
      i: board.length,
      type: 'gap',
      name: '路边空地',
      icon: '🟩',
      price: 0,
      gx: (Number(tile.gx) + Number(next.gx)) / 2,
      gy: (Number(tile.gy) + Number(next.gy)) / 2,
    });
  }
  return board;
}

// 给存量地图补土地数据，并按土地类型/主题系数重算地价
function migrateMapLands() {
  const rows = db.prepare('SELECT id, theme, size, tiles FROM maps').all();
  let changed = 0;
  for (const row of rows) {
    const tiles = safeTiles(row.tiles);
    if (!tiles.length) continue;
    const total = Number(row.size) || tiles.length;
    let dirty = false;
    const next = tiles.map((tile) => {
      if (tile.type !== 'property') return tile;
      const landType = LAND_TYPES[tile.landType] && tile.landVersion === LAND_VERSION
        ? tile.landType
        : landTypeFor(tile.i || 0, row.theme);
      const land = LAND_TYPES[landType];
      const theme = THEME_MAP[row.theme];
      const priceFactor = (theme ? theme.priceFactor : 1) * land.priceMult;
      const progress = total > 1 ? (tile.i || 0) / total : 0;
      const base = 55 + progress * 70 + ((tile.i || 0) % 4) * 5;
      const price = Math.max(30, roundTo5((base * priceFactor) / 5) * 5);
      const buildings = buildingsFor(row.theme, landType).map((b) => ({
        ...b,
        cost: buildCost({ price, landType }, b.level),
      }));
      const buildingVariant = tile.landVersion === LAND_VERSION && Number.isInteger(tile.buildingVariant)
        ? tile.buildingVariant % BUILDING_VARIANTS
        : variantFor(tile.i || 0, row.theme, landType);
      const merged = {
        ...tile,
        name: land.name,
        icon: land.icon,
        price,
        landType,
        landVersion: LAND_VERSION,
        landName: land.name,
        buildingVariant,
        buildings,
      };
      if (
        tile.name === land.name &&
        tile.icon === land.icon &&
        tile.price === price &&
        tile.landType === landType &&
        tile.landVersion === LAND_VERSION &&
        tile.buildingVariant === buildingVariant &&
        Array.isArray(tile.buildings) &&
        tile.buildings.length === buildings.length &&
        tile.buildings.every((b, i) => b && b.name === buildings[i].name && b.cost === buildings[i].cost)
      ) {
        return tile;
      }
      dirty = true;
      return merged;
    });
    if (!dirty) continue;
    db.prepare("UPDATE maps SET tiles = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(
      JSON.stringify(next),
      row.id
    );
    changed++;
  }
  return changed;
}

function buildMap(themeKey, steps) {
  const theme = THEME_MAP[themeKey];
  const n = normalizeSteps(steps);
  if (!theme) throw new Error('主题不存在');

  const specialStep = Math.max(7, Math.round(n / 14));
  const tiles = [];
  let propertyOrdinal = 0;
  let eventCount = 0;
  let bonusCount = 0;

  for (let i = 0; i < n; i++) {
    if (i === 0) {
      tiles.push({ i, name: '起点', type: 'start', icon: '🚩', color: '#ffc93c', price: 0 });
      continue;
    }
    if (i % specialStep === 0) {
      const isEvent = eventCount <= bonusCount;
      if (isEvent) {
        const def = EVENT_NAMES[eventCount % EVENT_NAMES.length];
        tiles.push({ i, name: def.name, type: 'event', icon: def.icon, color: '#ffd166', price: 0 });
        eventCount++;
      } else {
        const def = BONUS_NAMES[bonusCount % BONUS_NAMES.length];
        tiles.push({ i, name: def.name, type: 'bonus', icon: def.icon, color: '#7ed957', price: 0 });
        bonusCount++;
      }
      continue;
    }
    const progress = i / n;
    const landType = landTypeFor(i, themeKey);
    const land = LAND_TYPES[landType];
    const price = Math.max(
      30,
      roundTo5(((55 + progress * 70 + (i % 4) * 5) * theme.priceFactor * land.priceMult) / 5) * 5
    );
    const buildings = buildingsFor(themeKey, landType).map((b) => ({
      ...b,
      cost: buildCost({ price, landType }, b.level),
    }));
    tiles.push({
      i,
      // 空地没有单独名称，只标土地种类；建筑名称在盖房时展示
      name: land.name,
      type: 'property',
      subject: SUBJECTS[(propertyOrdinal + themeKey.length) % SUBJECTS.length],
      icon: land.icon,
      price,
      landType,
      landVersion: LAND_VERSION,
      landName: land.name,
      buildingVariant: variantFor(i, themeKey, landType),
      buildings,
    });
    propertyOrdinal++;
  }

  return {
    theme: theme.key,
    themeName: theme.name,
    themeIcon: theme.icon,
    themeColor: theme.color,
    size: n,
    tiles: applyLayout(tiles),
    stats: {
      properties: tiles.filter((t) => t.type === 'property').length,
      events: eventCount,
      bonuses: bonusCount,
    },
  };
}

function uniqueMapName(base, steps, themeName) {
  let name = String(base || '').trim() || `${themeName || '知识'} · ${steps} 步`;
  if (name.length > 40) name = name.slice(0, 40).trim();
  if (!db.prepare('SELECT id FROM maps WHERE name = ?').get(name)) return name;
  let i = 2;
  while (db.prepare('SELECT id FROM maps WHERE name = ?').get(`${name}（${i}）`)) i++;
  return `${name}（${i}）`;
}

function rowToSummary(row) {
  const tiles = safeTiles(row.tiles);
  const theme = THEME_MAP[row.theme] || null;
  const landCounts = { commercial: 0, residential: 0, industrial: 0, education: 0 };
  for (const tile of tiles) {
    if (tile.type === 'property' && landCounts[tile.landType] !== undefined) landCounts[tile.landType] += 1;
  }
  return {
    id: row.id,
    name: row.name,
    theme: row.theme,
    themeName: theme ? theme.name : row.theme,
    themeIcon: theme ? theme.icon : '🗺️',
    themeColor: theme ? theme.color : '#8a849e',
    size: row.size,
    active: !!row.active,
    builtin: !!row.builtin,
    propertyCount: tiles.filter((t) => t.type === 'property').length,
    eventCount: tiles.filter((t) => t.type === 'event').length,
    bonusCount: tiles.filter((t) => t.type === 'bonus').length,
    landCounts,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function safeTiles(raw) {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function rowToMap(row) {
  return { ...rowToSummary(row), tiles: safeTiles(row.tiles) };
}

function createMap({ theme, size, steps, name, builtin = false, createdBy = null }) {
  const built = buildMap(theme, steps === undefined ? size : steps);
  const finalName = uniqueMapName(name, built.size, built.themeName);
  const info = db
    .prepare(
      'INSERT INTO maps (name, theme, size, tiles, active, builtin, created_by, layout_version) VALUES (?, ?, ?, ?, 1, ?, ?, ?)'
    )
    .run(
      finalName,
      built.theme,
      built.size,
      JSON.stringify(built.tiles),
      builtin ? 1 : 0,
      createdBy,
      HIGHWAY_LAYOUT_VERSION
    );
  return getMapById(Number(info.lastInsertRowid));
}

function getMapById(id) {
  const row = db.prepare('SELECT * FROM maps WHERE id = ?').get(id);
  return row ? rowToMap(row) : null;
}

function getMapRow(id) {
  return db.prepare('SELECT * FROM maps WHERE id = ?').get(id);
}

function listActiveMaps() {
  return db.prepare('SELECT * FROM maps WHERE active = 1 ORDER BY size ASC, id ASC').all().map(rowToSummary);
}

function listAllMaps() {
  return db.prepare('SELECT * FROM maps ORDER BY id DESC').all().map(rowToSummary);
}

function themesMeta() {
  return THEMES.map((t) => ({
    key: t.key,
    name: t.name,
    icon: t.icon,
    color: t.color,
    desc: t.desc,
    nameCount: t.names.length,
  }));
}

function seedDefaultMaps() {
  const count = db.prepare('SELECT COUNT(*) c FROM maps').get().c;
  if (count > 0) return 0;
  const defs = [
    { theme: 'campus', steps: 50, name: '校园启航 · 50 步' },
    { theme: 'food', steps: 60, name: '美食环游 · 60 步' },
    { theme: 'china', steps: 100, name: '中华名城 · 100 步' },
    { theme: 'space', steps: 100, name: '星际远征 · 100 步' },
    { theme: 'future', steps: 150, name: '未来都市 · 150 步' },
  ];
  for (const def of defs) createMap({ ...def, builtin: true });
  return defs.length;
}

module.exports = {
  STEP_MIN,
  STEP_MAX,
  STEP_DEFAULT,
  STEP_PRESETS,
  THEMES,
  THEME_MAP,
  THEME_BUILDINGS,
  LAND_TYPES,
  LAND_KEYS,
  BUILDING_VARIANTS,
  LEVELS,
  MAX_LEVEL,
  RENT_MULT,
  UPGRADE_MULT,
  BUILD_COST_MULT,
  buildMap,
  generateCyclePath,
  generateHighwayPath,
  normalizeSteps,
  isContinuousLoop,
  applyLayout,
  hasLayout,
  migrateMapLayouts,
  migrateMapLands,
  landTypeFor,
  buildingsFor,
  ensureTileLand,
  ensureTilesLands,
  expandBoardWithGaps,
  landOf,
  rentFor,
  buildCost,
  upgradeCost,
  rentTable,
  landLevels,
  createMap,
  getMapById,
  getMapRow,
  listActiveMaps,
  listAllMaps,
  themesMeta,
  seedDefaultMaps,
};
