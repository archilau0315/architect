/**
 * [标准化] 用户等级配置 - 系统单一事实来源
 * 
 * 本文件定义了系统中所有用户等级的积分配额和相关配置。
 * 所有组件都应该从这里导入配置，而不是硬编码数值。
 * 
 * 等级说明:
 * - free (免费): 每日 200 积分
 * - beta (内测): 每日 200 积分
 * - basic (基础): 每日 400 积分  
 * - pro (专业): 每日 1,500 积分
 * - plus (高级): 每日 2,000 积分
 */

import { currentLang } from '../studio/ui/theme';

export type UserTier = 'free' | 'beta' | 'basic' | 'pro' | 'plus' | 'dev';

/** 档位文案按当前语言取值（纯配置模块，不在 Provider 树内，故用 currentLang()） */
const tr = (zh: string, en: string) => (currentLang() === 'en' ? en : zh);

export interface TierConfig {
  dailyPoints: number;
  monthlyPoints: number;
  label: string;
  description?: string;
  imageWatermarkFreeDownloads: number; // 图片无水印下载次数（0=不支持，-1=无限）
  videoWatermarkFreeDownloads: number; // 视频无水印下载次数（0=不支持，-1=无限）
}

// [标准化] 用户等级每日积分配置 - 系统单一事实来源
export const TIER_CONFIG: Record<UserTier, TierConfig> = {
  free: {
    dailyPoints: 200,
    monthlyPoints: 6000,
    get label() { return tr('免费用户', 'Free'); },
    get description() { return tr('基础功能访问权限', 'Basic access'); },
    imageWatermarkFreeDownloads: 0,
    videoWatermarkFreeDownloads: 0
  },
  beta: {
    dailyPoints: 200,
    monthlyPoints: 6000,
    get label() { return tr('内测用户', 'Beta'); },
    get description() { return tr('内测体验权限', 'Early beta access'); },
    imageWatermarkFreeDownloads: -1,
    videoWatermarkFreeDownloads: 0
  },
  basic: {
    dailyPoints: 400,
    monthlyPoints: 12000,
    get label() { return tr('基础级', 'Basic'); },
    get description() { return tr('基础付费套餐', 'Entry paid plan'); },
    imageWatermarkFreeDownloads: 10,
    videoWatermarkFreeDownloads: 0
  },
  pro: {
    dailyPoints: 1500,
    monthlyPoints: 45000,
    get label() { return tr('PRO级', 'Pro'); },
    get description() { return tr('专业付费套餐', 'Professional paid plan'); },
    imageWatermarkFreeDownloads: 50,
    videoWatermarkFreeDownloads: 5
  },
  plus: {
    dailyPoints: 2000,
    monthlyPoints: 60000,
    get label() { return tr('PLUS级', 'Plus'); },
    get description() { return tr('高级付费套餐', 'Advanced paid plan'); },
    imageWatermarkFreeDownloads: -1,
    videoWatermarkFreeDownloads: -1
  },
  dev: {
    dailyPoints: 999999999,
    monthlyPoints: 999999999,
    get label() { return tr('开发者', 'Developer'); },
    get description() { return tr('内部开发账号', 'Internal developer account'); },
    imageWatermarkFreeDownloads: -1,
    videoWatermarkFreeDownloads: -1
  }
};

/**
 * 获取指定用户等级的配置
 */
export function getTierConfig(tier: UserTier | string): TierConfig {
  return TIER_CONFIG[tier as UserTier] || TIER_CONFIG.free;
}

/**
 * 获取指定用户等级的每日积分配额
 */
export function getDailyPoints(tier: UserTier | string): number {
  return getTierConfig(tier).dailyPoints;
}

/**
 * 获取指定用户等级的每月积分配额
 */
export function getMonthlyPoints(tier: UserTier | string): number {
  return getTierConfig(tier).monthlyPoints;
}

/**
 * 验证用户等级是否有效
 */
export function isValidTier(tier: string): tier is UserTier {
  return tier in TIER_CONFIG;
}

/**
 * 格式化积分数值显示（添加千位分隔符）
 */
export function formatPoints(points: number): string {
  return points.toLocaleString();
}

/**
 * 获取所有用户等级列表
 */
export function getAllTiers(): UserTier[] {
  return Object.keys(TIER_CONFIG) as UserTier[];
}

export default TIER_CONFIG;