// 题库分类体系：每个学科 4 个分类，供开局选择与后台管理使用。
// key 用于存储，name/icon 用于界面展示。

const SUBJECT_CATEGORIES = {
  math: [
    { key: 'number', name: '数与运算', icon: '🔢', desc: '计算、数位、分数小数与方程' },
    { key: 'geometry', name: '图形与几何', icon: '📐', desc: '图形、周长面积体积与角度' },
    { key: 'statistics', name: '统计与规律', icon: '📊', desc: '找规律、平均数与可能性' },
    { key: 'applied', name: '综合应用', icon: '🧮', desc: '生活场景中的数学问题' },
  ],
  chinese: [
    { key: 'word', name: '字词基础', icon: '✍️', desc: '拼音、字形、量词与词语' },
    { key: 'sentence', name: '句子与修辞', icon: '💬', desc: '标点、病句、句式与修辞' },
    { key: 'poem', name: '古诗文', icon: '📜', desc: '诗词名句、作者与文言' },
    { key: 'reading', name: '阅读与常识', icon: '📚', desc: '课文理解、道理与文学常识' },
  ],
  english: [
    { key: 'vocab', name: '词汇拼写', icon: '🔤', desc: '单词、字母、数字与词义' },
    { key: 'grammar', name: '语法时态', icon: '🧩', desc: '时态、句型、介词与语法填空' },
    { key: 'comm', name: '情景交际', icon: '💬', desc: '问候、问答与日常对话' },
    { key: 'reading', name: '阅读与表达', icon: '📖', desc: '句意理解、短文与表达' },
  ],
  science: [
    { key: 'life', name: '生命科学', icon: '🌱', desc: '植物、动物与人体' },
    { key: 'matter', name: '物质科学', icon: '⚗️', desc: '水、空气、声光热电磁' },
    { key: 'earth', name: '地球宇宙', icon: '🌍', desc: '地球、月相、天气与太阳系' },
    { key: 'tech', name: '科技生活', icon: '🔧', desc: '简单机械、能源与环保' },
  ],
};

const QUESTION_TYPES = {
  choice: { key: 'choice', name: '单选题', icon: '🅰️' },
  judge: { key: 'judge', name: '判断题', icon: '✅' },
};

const CATEGORY_MAP = {};
for (const [subject, list] of Object.entries(SUBJECT_CATEGORIES)) {
  CATEGORY_MAP[subject] = {};
  for (const c of list) CATEGORY_MAP[subject][c.key] = c;
}

const DEFAULT_CATEGORY = { math: 'number', chinese: 'word', english: 'vocab', science: 'life' };

// 分类关键词规则：按顺序匹配，命中即返回。数组最后一项是兜底分类。
const RULES = {
  math: [
    ['statistics', /找规律|平均数|可能性|统计|条形|折线|扇形|概率|摸到|抽到|后面连续的数是|^\d+(\s*,\s*\d+)+\s*,\s*\?/],
    ['geometry', /长方形|正方形|三角形|平行四边形|梯形|棱长|正方体|长方体|圆柱|圆锥|周长|面积|体积|直角|平角|钝角|锐角|角度|∠|对称|线段|射线|直线|等腰|三角尺|公顷|边长|半径|直径|圆弧/],
    ['applied', /买了|买|一共|还剩|剩下|平均分给|每盒|每支|每本|付|找回|行驶|速度|原价|打折|折后|利息|存入|涨价|降价|绳子|队伍|同学|小明|小红|妈妈|花坛|剪去|送出|运走|分给|几岁|年龄|彩笔|铅笔|苹果|梨|\d{1,2}:\d{2}/],
    ['number', null],
  ],
  chinese: [
    ['sentence', /修辞|标点|语病|关联词|句子|改成|改为|缩句|扩句|句式|反问句|被字句|把字句|说明方法|完整/],
    ['poem', /下一句|诗句|古诗|文言|论语|孟子|孔子|司马迁|善哉|乎|诗作|诗篇|静夜思|春晓|咏鹅|悯农|咏柳|登鹳雀楼|望庐山瀑布|赠刘景文|山行|望天门山|饮湖上|题西林壁|暮江吟|雪梅|出塞|凉州词|夏日绝句|别董大|泊船瓜洲|秋思|长相思|示儿|题临安邸|己亥杂诗|山居秋暝|枫桥夜泊|渔歌子|游子吟|鸟鸣涧|石灰吟|竹石|闻官军|春夜喜雨|水调歌头|西江月|浪淘沙|江南春|书湖阴先生壁|伯牙鼓琴|学弈|两小儿辩日|七律/],
    ['reading', /课文|告诉|道理|说明|表达|赞美|怀念|精神|名言|讽刺|体现|情感|启示|主要|出自哪篇|《[^》]*》中|谁说的|代表|作品|小说|散文|作家/],
    ['word', /拼音|部首|笔画|几笔|几画|量词|反义词|近义词|组词|多音字|读音|错别字|词语|成语|词义|意思是|字|词/],
  ],
  english: [
    ['reading', /🍎|How many apples|[“"][^”"]{6,}[”"].{0,6}(意思|含义)|中文意思|指的是|Which one is|说明什么|这段|这篇/],
    ['vocab', /字母|数字|颜色|星期|几月|用英语说|英文是|的意思是|Which is a color|fruit|单词|反义词|one, two|前面的字母|后面的字母|之间的字母|按顺序排列|中“[^”]*”表示/],
    ['comm', /回答|回应|打招呼|问候|你说|问别人|说什么|对话|How are you|Thank you|Happy birthday|Would you like|Can I have|Where are you from|What’s your name|What's your name|How old|How much|What time|How many|Where is|Whose|What’s the matter|What's the matter|hobby|weekend|How do you get|How do you go/],
    ['grammar', /时态|应填|一般现在时|现在进行时|一般过去时|一般将来时|现在完成时|过去进行时|第三人称|否定句|疑问句|比较级|最高级|介词|复数|过去式|动词原形|从句|被动|虚拟|worth|固定搭配|___/],
    ['vocab', null],
  ],
  science: [
    ['life', /植物|动物|蚂蚁|蜗牛|蝴蝶|蚕|鱼|鸟|昆虫|种子|发芽|根|茎|叶|花|果实|人体|器官|呼吸|消化|营养|血液|哺乳|卵生|脊椎|生态|分解者|遗传|大熊猫|蚯蚓|冬眠|翅膀|肺|微生物/],
    ['tech', /工具|机械|杠杆|滑轮|斜面|轮轴|省力|费力|能源|可再生|不可再生|发电|环保|垃圾|回收|污染|噪声|保护环境|保护土壤|地震仪|技术|发明|电灯/],
    ['earth', /太阳|月亮|月相|地球|行星|太阳系|季节|四季|天气|降雨|气温|云|雨|雪|冰雹|昼夜|自转|公转|潮汐|日食|月食|化石|岩石|土壤|地震|火山|恒星|宇宙|影子|方向|升起|海洋|陆地/],
    ['matter', /水|空气|声音|声|光|镜|热|冷|温度|磁铁|磁极|电|电路|电池|导体|绝缘|材料|吸水|溶解|蒸发|沸腾|冰|水蒸气|化学变化|物理变化|生锈|保温|三棱镜|放大镜|显微镜|浮力|气体|液体|固体|燃烧|颜色|彩虹/],
    ['life', null],
  ],
};

function classifyQuestion(subject, question = '', explanation = '') {
  const rules = RULES[subject];
  if (!rules) return '';
  const text = `${question} ${explanation}`;
  for (const [category, pattern] of rules) {
    if (!pattern || pattern.test(text)) return category;
  }
  return DEFAULT_CATEGORY[subject] || '';
}

function categoryMeta(subject, category) {
  return (CATEGORY_MAP[subject] && CATEGORY_MAP[subject][category]) || null;
}

module.exports = {
  SUBJECT_CATEGORIES,
  CATEGORY_MAP,
  QUESTION_TYPES,
  DEFAULT_CATEGORY,
  classifyQuestion,
  categoryMeta,
};
