/**
 * P1-B 工作台通用工具
 * 只放项目/分镜/资产共用的纯函数，避免三个服务重复实现校验。
 */

const toJsonText = (value) => {
  if (value == null) return null;
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value); } catch { return null; }
};

const parseJson = (text) => {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
};

const clampInt = (value, min, max, fallback) => {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
};

const normalizeText = (value, maxLen) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
};

const normalizeOptionalText = (value, maxLen) => {
  if (value == null) return null;
  return String(value).slice(0, maxLen);
};

const ASSET_TYPES = ['scene', 'character', 'style', 'reference_image', 'logo'];
const normalizeAssetType = (value) => (ASSET_TYPES.includes(value) ? value : 'reference_image');

/** 资产只接受存储引用：http(s)、协议相对或站内 /public 路径；拒绝 Base64 与 data URI */
const isSafeStorageRef = (value) => {
  if (typeof value !== 'string') return false;
  const ref = value.trim();
  if (!ref || ref.length > 2048) return false;
  if (ref.startsWith('data:')) return false;
  if (ref.startsWith('/public/') || ref.startsWith('/uploads/')) return true;
  return ref.startsWith('http://') || ref.startsWith('https://');
};

module.exports = {
  toJsonText,
  parseJson,
  clampInt,
  normalizeText,
  normalizeOptionalText,
  ASSET_TYPES,
  normalizeAssetType,
  isSafeStorageRef
};
