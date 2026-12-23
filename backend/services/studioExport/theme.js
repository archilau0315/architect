/**
 * 方案册设计令牌（E5）
 *
 * 一个项目的一份册子只用一套模板，不按页混搭：
 *   A 黑荧绿：竞标路演 / 概念发布，图为主
 *   B 瑞士国际主义：技术评审 / 正式交付，默认，适合连续文字页
 * 颜色统一存不带 # 的十六进制，PPTX 直接用，HTML 用 css() 补 #。
 */

const TEMPLATES = {
  A: {
    key: 'A',
    name: '黑荧绿',
    background: '0A0A0A',
    ink: 'FFFFFF',
    accent: '39FF14',
    muted: '8A8A8A',
    rule: '1F1F1F',
    titleSize: 54,
    subSize: 20,
    bodySize: 16,
    captionSize: 11,
    margin: 0.56,
    serif: false
  },
  B: {
    key: 'B',
    name: '瑞士国际主义',
    background: 'FFFFFF',
    ink: '111111',
    accent: '5F7161',
    muted: '6B6B6B',
    rule: 'DADADA',
    titleSize: 30,
    subSize: 18,
    bodySize: 14,
    captionSize: 10,
    margin: 0.67,
    serif: false
  }
};

function getTheme(key) {
  return TEMPLATES[String(key || '').toUpperCase()] || TEMPLATES.B;
}

/** HTML 用的颜色 */
function css(color) {
  return `#${color}`;
}

module.exports = { TEMPLATES, getTheme, css, DEFAULT_TEMPLATE: 'B' };
