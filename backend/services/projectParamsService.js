/**
 * 项目参数：从设计条件/场地摘要解析，可被 siteParams 覆盖
 * 目标是去掉各生成器里写死的 350㎡/5卧/40×27.6m/1.8m
 */

function first(text, patterns) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && match[1] !== undefined) return Number(match[1]);
  }
  return null;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function parseParams({ designConditions = '', siteAnalysis = '', siteParams = null, name = '' } = {}) {
  const text = `${designConditions}\n${siteAnalysis}`;
  const explicit = siteParams && typeof siteParams === 'object' ? siteParams : {};

  const totalArea = explicit.totalArea || first(designConditions, [
    /建筑面积[^\d]{0,6}(\d+(?:\.\d+)?)\s*(?:平米|平方米|㎡)/,
    /总建筑面积[^\d]{0,6}(\d+(?:\.\d+)?)/,
    /(\d+(?:\.\d+)?)\s*(?:平米|平方米|㎡)/
  ]) || 350;

  const siteArea = explicit.siteArea || first(text, [
    /用地(?:面积)?[^\d]{0,8}(\d+(?:\.\d+)?)\s*(?:平米|平方米|㎡)/,
    /地块[^\d]{0,12}(\d+(?:\.\d+)?)\s*(?:平米|平方米|㎡)/,
    /占地面积[^\d]{0,8}(\d+(?:\.\d+)?)\s*(?:平米|平方米|㎡)/
  ]);

  const floors = explicit.floors || (/(\d+)\s*层/.test(designConditions) ? Number(designConditions.match(/(\d+)\s*层/)[1]) : (/两层/.test(designConditions) ? 2 : 2));
  const bedrooms = explicit.bedrooms || first(designConditions, [/(\d+)\s*间卧室/]) || 5;
  const bathrooms = explicit.bathrooms || first(designConditions, [/(\d+)\s*个卫生间/, /(\d+)\s*卫/]) || 5;
  const cars = explicit.cars !== undefined ? Number(explicit.cars) : (
    first(designConditions, [/(\d+)\s*辆(?:小)?汽车/]) ||
    (/双车位/.test(designConditions) ? 2 : (/单车位/.test(designConditions) ? 1 : 2))
  );

  const dimMatch = text.match(/(\d+(?:\.\d+)?)\s*m\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*m/);
  let lotW = explicit.lotW || (dimMatch ? Number(dimMatch[1]) : null);
  let lotH = explicit.lotH || (dimMatch ? Number(dimMatch[2]) : null);
  let lotEstimated = false;
  const effSiteArea = siteArea || Math.max(totalArea * 2.2, totalArea + 150);
  if (!lotW || !lotH) {
    lotW = round1(Math.sqrt(effSiteArea * 1.45));
    lotH = round1(effSiteArea / lotW);
    lotEstimated = true;
  }

  const rangeMatch = text.match(/(\d+(?:\.\d+)?)\s*[–\-~—至]\s*(\d+(?:\.\d+)?)\s*m/);
  const minLevel = explicit.minLevel || (rangeMatch ? Number(rangeMatch[1]) : null);
  const maxLevelValue = explicit.maxLevel || (rangeMatch ? Number(rangeMatch[2]) : null);
  const levelDrop = explicit.levelDrop || first(text, [/高差[^\d]{0,6}(\d+(?:\.\d+)?)\s*m/]) ||
    (minLevel != null && maxLevelValue != null ? round1(maxLevelValue - minLevel) : 1.8);
  const datum = explicit.datum || first(text, [/±0(?:\.00)?[^\d]{0,10}(\d+(?:\.\d+)?)/, /设[^\d]{0,4}(\d+(?:\.\d+)?)\s*m/]) ||
    (maxLevelValue != null ? round1(maxLevelValue - levelDrop * 0.4) : round1(levelDrop * 30 + 0.3));

  return {
    name: name || '',
    totalArea,
    floors,
    bedrooms,
    bathrooms,
    cars,
    siteArea: round1(effSiteArea),
    lotW,
    lotH,
    lotEstimated,
    minLevel: minLevel ?? null,
    maxLevel: maxLevelValue ?? null,
    levelDrop,
    datum,
    setbacks: explicit.setbacks || { north: 3, east: 5, west: 6, south: 6 },
    source: Object.keys(explicit).length ? 'explicit' : 'parsed'
  };
}

module.exports = { parseParams };
