/**
 * 行业模板：预置任务项、角色与交付物
 * 选模板后走 brief → 执行 → 交付，不需要改代码
 */

const TEMPLATES = [
  {
    key: 'architecture',
    name: '建筑 / 空间',
    desc: '概念提案、材料板、效果图说明',
    deliverables: ['pptx', 'html'],
    tasks: [
      { title: '场地与约束', kind: 'research', agentKey: 'strategist', instruction: '梳理现状地形图与设计条件：红线、退界、高差、周边关系，提炼 5 条硬约束。' },
      { title: '概念叙事', kind: 'strategy', agentKey: 'strategist', instruction: '给出一句概念主张与三条设计策略，每条不超过 30 字。' },
      { title: '案例与先例研究', kind: 'precedent', agentKey: 'researcher', instruction: '从工作室资料库检索相关案例与先例，列出命中资料与可借鉴点；没有就说明没有，不编造外部案例。' },
      { title: '参考图搜集', kind: 'references', agentKey: 'researcher', instruction: '从知识库图片资产收集参考图，存入项目素材库并列出链接。' },
      { title: '面积分配与房间表', kind: 'program', agentKey: 'layout', instruction: '按总建筑面积 350 平米、两层做面积分配表：逐项列出房间/功能区与面积（平米），一层与二层分别小计，总计必须等于 350；必须逐个列出 5 间卧室（含 2 个主卧套间：卧室+卫生间+衣帽间）、5 个卫生间（主卫 2 个 + 其余 3 个，逐个列面积，不允许合并）、大厨房连餐厅、双车位车库；卫生间数量必须正好 5 个。只做表格与说明，不编造缺失的地块数据。' },
      { title: '主视觉方向', kind: 'visual', agentKey: 'visual', instruction: '描述 3 张主视觉：构图、材质、光线、色彩，避免形容词堆砌。' },
      { title: '分镜脚本', kind: 'storyboard', agentKey: 'storyboard', instruction: '给出 6 个镜头：场景、镜头、机位、运镜、时长与提示词。' },
      { title: '材料与构造', kind: 'materials', agentKey: 'visual', instruction: '列出主材 5 种（含替代方案）与对应构造做法，说明为什么。' },
      { title: '总图落位', kind: 'site', agentKey: 'strategist', instruction: '依据红线（Lot 4 DP 6678，1103.7㎡）、东侧 Chelmsford Avenue、南侧 Driveway、北高南低约 1.8m，给出 2 个建筑落位方案：建筑占地与位置、与红线退距（建议值）、庭院与入口、车库与车道衔接、竖向处理。标注建议值，缺失规范写「资料未提供，需补充」。' },
      { title: '平面功能关系', kind: 'plan', agentKey: 'layout', instruction: '按 350㎡ 两层、5 卧 5 卫、双主卧套间、大厨房连餐厅、双车位车库，给出一层与二层的房间邻接关系与流线（入户—客厅—餐厨—车库；二层主卧/次卧/家庭厅），说明动静分区与采光朝向；不需要精确尺寸，给出面积建议值与关系即可。' },
      { title: '图纸生成', kind: 'drawings', agentKey: 'layout', instruction: '按几何雏形生成一层/二层平面、剖面、立面 SVG，并说明图面内容与比例。' },
      { title: '总平上色与鸟瞰', kind: 'mediaplan', agentKey: 'visual', instruction: '以项目现状图为参考，生成总平上色与鸟瞰效果图并入库。' },
      { title: '提案大纲', kind: 'outline', agentKey: 'layout', instruction: '给出提案页序与每页一句话要点，页数不限，按内容需要组织。' },
      { title: '版式细化', kind: 'slides', agentKey: 'layout', instruction: '每页标题不超过 28 字，列出图表与配图建议。' },
      { title: '项目落地页', kind: 'page', agentKey: 'frontend', instruction: '输出单文件 HTML 落地页结构：首屏、策略、案例、联系。' },
      { title: '审核与验收', kind: 'review', agentKey: 'strategist', instruction: '按验收标准核对：品牌色、页数、字数、链接、错别字。' },
      { title: '三档预算概算', kind: 'budget', agentKey: 'strategist', instruction: '按建筑面积给出基础/品质/豪华三档概算与分项占比，并附 CSV 下载。' },
    ]
  },
  {
    key: 'brand',
    name: '品牌 / 营销',
    desc: '品牌手册、活动提案、落地页',
    deliverables: ['pptx', 'html'],
    tasks: [
      { title: '品牌与竞品', kind: 'research', agentKey: 'strategist', instruction: '梳理品牌现状与 3 个竞品，提炼差异化机会 3 条。' },
      { title: '定位与主张', kind: 'strategy', agentKey: 'strategist', instruction: '给出定位、目标人群与一句主张，附三条支撑理由。' },
      { title: '视觉调性', kind: 'visual', agentKey: 'visual', instruction: '定义色彩、字体、图形与影像风格，给出禁用项。' },
      { title: '活动创意', kind: 'campaign', agentKey: 'strategist', instruction: '给出 3 个活动创意，每个含主题、玩法、传播渠道。' },
      { title: '内容排期', kind: 'plan', agentKey: 'layout', instruction: '按 4 周给出内容排期与每期主题。' },
      { title: '落地页', kind: 'page', agentKey: 'frontend', instruction: '输出单文件 HTML 落地页：首屏、卖点、案例、表单。' },
      { title: '审核', kind: 'review', agentKey: 'strategist', instruction: '核对品牌一致性、合规表述与链接。' }
    ]
  },
  {
    key: 'ecommerce',
    name: '电商',
    desc: '商品详情页、短视频脚本',
    deliverables: ['pptx', 'html'],
    tasks: [
      { title: '商品卖点', kind: 'research', agentKey: 'strategist', instruction: '提炼 5 个卖点，按用户决策顺序排序，并写一句主标题。' },
      { title: '人群与场景', kind: 'strategy', agentKey: 'strategist', instruction: '写清 2 类目标人群与对应使用场景。' },
      { title: '详情页结构', kind: 'outline', agentKey: 'layout', instruction: '给出详情页 8 屏结构：每屏目的、文案、图片建议。' },
      { title: '主图方向', kind: 'visual', agentKey: 'visual', instruction: '描述 3 张主图的构图、背景、道具与光线。' },
      { title: '短视频脚本', kind: 'video', agentKey: 'storyboard', instruction: '写 15 秒短视频脚本：6 个镜头，含画面、字幕、节奏。' },
      { title: '详情页', kind: 'page', agentKey: 'frontend', instruction: '输出单文件 HTML 详情页骨架。' },
      { title: '审核', kind: 'review', agentKey: 'strategist', instruction: '核对价格、规格、促销信息与合规词。' }
    ]
  },
  {
    key: 'education',
    name: '教育',
    desc: '课程大纲、课件',
    deliverables: ['pptx', 'html'],
    tasks: [
      { title: '学情与目标', kind: 'research', agentKey: 'strategist', instruction: '写清目标学员、先修要求与 3 条可测学习目标。' },
      { title: '课程结构', kind: 'outline', agentKey: 'layout', instruction: '给出 6 讲结构：每讲主题、要点、练习。' },
      { title: '课件大纲', kind: 'slides', agentKey: 'layout', instruction: '按每讲 10 页给出课件页序与要点。' },
      { title: '案例与练习', kind: 'practice', agentKey: 'strategist', instruction: '为每讲设计 1 个案例与 1 个练习，附参考答案要点。' },
      { title: '视觉规范', kind: 'visual', agentKey: 'visual', instruction: '定义课件配色、字号层级与图示风格。' },
      { title: '课程页', kind: 'page', agentKey: 'frontend', instruction: '输出单文件 HTML 课程介绍页。' },
      { title: '审核', kind: 'review', agentKey: 'strategist', instruction: '核对知识点准确性、难度梯度与时长。' }
    ]
  },
  {
    key: 'game',
    name: '游戏',
    desc: '概念设定、风格板、关卡/剧情大纲',
    deliverables: ['pptx', 'html'],
    tasks: [
      { title: '世界观', kind: 'research', agentKey: 'strategist', instruction: '写清时代、规则、核心冲突，300 字以内。' },
      { title: '核心玩法', kind: 'strategy', agentKey: 'strategist', instruction: '用一句话说清玩家做什么、为什么爽，附 3 条设计约束。' },
      { title: '角色设定', kind: 'visual', agentKey: 'visual', instruction: '描述 3 个核心角色的外形、性格、动机与视觉识别点。' },
      { title: '风格板', kind: 'visual', agentKey: 'visual', instruction: '给出色彩、材质、镜头语言与参考方向（文档级）。' },
      { title: '剧情/关卡大纲', kind: 'outline', agentKey: 'storyboard', instruction: '给出 5 章剧情或 5 个关卡的目标、冲突与奖励。' },
      { title: '设计文档', kind: 'slides', agentKey: 'layout', instruction: '整理成 10 页设计文档：目标、玩法、角色、关卡、范围。' },
      { title: '提案页', kind: 'page', agentKey: 'frontend', instruction: '输出单文件 HTML 提案页（仅文档级，不做引擎资产）。' },
      { title: '审核', kind: 'review', agentKey: 'strategist', instruction: '检查范围是否可控、文档是否可执行。' }
    ]
  }
];

function listTemplates() {
  return TEMPLATES.map(({ key, name, desc, deliverables, tasks }) => ({
    key,
    name,
    desc,
    deliverables,
    taskCount: tasks.length
  }));
}

function getTemplate(key) {
  return TEMPLATES.find((item) => item.key === key) || null;
}

module.exports = { listTemplates, getTemplate };
