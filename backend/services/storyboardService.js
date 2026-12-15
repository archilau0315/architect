/**
 * 分镜脚本：确定性输出 6 个镜头（场景、镜头、运镜、时长、提示词）
 */
const SHOTS = [
  { no: 1, scene: '鸟瞰总图', lens: '24mm', height: '航拍 30m', movement: '缓慢前推', seconds: 5, prompt: '日间鸟瞰，红线内两栋体量与南向庭院，车道从南侧进入' },
  { no: 2, scene: '街道人视', lens: '35mm', height: '人视 1.6m', movement: '水平横移', seconds: 4, prompt: '黄昏街景，坡屋顶、钢檐口、木格栅与石材基座，暖色室内光' },
  { no: 3, scene: '入口门厅', lens: '35mm', height: '人视 1.6m', movement: '推门进入', seconds: 4, prompt: '东侧入口经门厅进入，视线穿过客厅到达南向庭院' },
  { no: 4, scene: '餐厨空间', lens: '24mm', height: '人视 1.5m', movement: '缓慢环摇', seconds: 4, prompt: '大厨房与餐厅相连，长桌与岛台，自然光从南侧进入' },
  { no: 5, scene: '二层主卧', lens: '35mm', height: '人视 1.5m', movement: '缓推', seconds: 4, prompt: '主卧套间，衣帽间与独立卫浴，窗景朝向庭院' },
  { no: 6, scene: '材料细节', lens: '85mm', height: '近景', movement: '固定', seconds: 4, prompt: '钢构节点、木格栅纹理与石材基座细节，侧光阴影' }
];

function buildStoryboard({ params = {}, total = 350 } = {}) {
  const shots = SHOTS;

  return [
    '## 分镜脚本（6 镜头）',
    '',
    `项目：${total}㎡ ${params.floors || 2} 层住宅；免费视频通道单段 ${params.videoSeconds || '4–5'} 秒。`,
    '',
    '| 镜头 | 场景 | 镜头 | 机位 | 运镜 | 时长 | 提示词 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...shots.map((shot) => `| ${shot.no} | ${shot.scene} | ${shot.lens} | ${shot.height} | ${shot.movement} | ${shot.seconds}s | ${shot.prompt} |`),
    '',
    '> 生成时把机位、运镜、镜头参数拼进提示词；每段视频单独生成，可用项目素材库中的效果图作为首帧。',
    ''
  ].join('\n');
}

const VIDEO_SHOTS = [
  { key: 'aerial', label: '鸟瞰', lens: '24mm', height: '航拍 30m', movement: '缓慢前推' },
  { key: 'street', label: '街景人视', lens: '35mm', height: '人视 1.6m', movement: '水平横移' },
  { key: 'interior', label: '室内', lens: '24mm', height: '人视 1.5m', movement: '缓慢环摇' },
  { key: 'detail', label: '细节', lens: '85mm', height: '近景', movement: '固定' }
];

function buildCameraPrompt(cameraKey, extra = '') {
  const shot = VIDEO_SHOTS.find((item) => item.key === cameraKey) || VIDEO_SHOTS[1];
  const text = `镜头：${shot.label}，${shot.lens} 镜头，${shot.height}，运镜：${shot.movement}`;
  return extra ? `${text}。${extra}` : text;
}

module.exports = { buildStoryboard, buildCameraPrompt, VIDEO_SHOTS, SHOTS };
