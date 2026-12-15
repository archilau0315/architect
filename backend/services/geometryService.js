/**
 * 几何雏形：把面积表房间拼成矩形布局（示意级，不用于施工）
 * 输入 program（getProgram 结果），输出每层房间坐标与建筑尺寸
 */
function r1(v) {
  return Math.round(v * 10) / 10;
}

function bandLayout(rooms, W, D, corridor = 1.2) {
  const bandD = (D - corridor) / 2;
  const items = rooms
    .filter((room) => !/走廊/.test(room.name))
    .map((room) => ({ ...room, w: room.area / Math.max(0.1, bandD), h: bandD }));
  const bands = [[], []];
  const sums = [0, 0];
  items.sort((a, b) => b.area - a.area).forEach((item) => {
    const idx = sums[0] <= sums[1] ? 0 : 1;
    bands[idx].push(item);
    sums[idx] += item.w;
  });
  bands.forEach((band, idx) => {
    const scale = sums[idx] > 0 ? W / sums[idx] : 1;
    let x = 0;
    band.forEach((item) => {
      item.x = r1(x);
      item.y = idx === 0 ? 0 : r1(bandD + corridor);
      item.w = r1(item.w * scale);
      item.h = r1(bandD);
      x += item.w;
    });
  });
  return {
    bands,
    corridor: { x: 0, y: r1(bandD), w: r1(W), h: corridor },
    bandD: r1(bandD)
  };
}

function buildGeometry({ program, floors }) {
  const W = Math.max(6, Math.round(Math.sqrt((program.total / floors) * 1.75) * 2) / 2);
  const D = r1(program.total / floors / W);
  const plans = [];
  if (program.floor1.length) plans.push({ floor: 1, title: '一层平面', rooms: program.floor1, ...bandLayout(program.floor1, W, D) });
  if (program.floor2.length) plans.push({ floor: 2, title: '二层平面', rooms: program.floor2, ...bandLayout(program.floor2, W, D) });
  return { width: W, depth: D, floorHeight: 3, roofRise: 1.5, plans };
}

module.exports = { buildGeometry, bandLayout };
