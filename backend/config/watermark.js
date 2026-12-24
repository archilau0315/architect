/**
 * 水印总开关
 * 本应用由用户自备 API Key，生图与视频默认不加水印；
 * 如需恢复加印，在 .env 里设置 WATERMARK_ENABLED=1 即可。
 */
function isWatermarkEnabled() {
  const value = String(process.env.WATERMARK_ENABLED || '').toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
}

module.exports = { isWatermarkEnabled };
