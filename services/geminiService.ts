import {
  getCurrentUserId,
  getProxiedUrl,
  getNextApiKey,
  DEFAULT_SYSTEM_PRESETS,
  MASTER_STYLES,
  useThirdPartyGateway,
  updateGatewayMode,
  setTokenReportHandler,
  reportTokens,
  parseJsonSafely,
  isPermissionError,
  isQuotaError,
  isRateLimitError,
  formatError
} from "./geminiCore.ts";
import { generateImage, compressImage, cropImageToRatio, applyWatermark } from "./geminiImageService.ts";
import { getVideoModelCapabilities, generateVideo } from "./geminiVideoService.ts";
import { analyzeImageWithKeywords, enhancePrompt, analyzeImage, generateReversePrompt, chat } from "./geminiChatService.ts";

export { getCurrentUserId, getProxiedUrl, getNextApiKey, DEFAULT_SYSTEM_PRESETS, MASTER_STYLES };
export type { ImageGenerationConfig, EnhancedPrompt, TokenUsage } from "./geminiCore.ts";

/**
 * GeminiService 门面
 * 实现已按职责拆分到 geminiCore / geminiImageService / geminiVideoService / geminiChatService，
 * 此处仅聚合导出，保持原有方法名与签名不变，调用方无需修改。
 */
export const GeminiService = {
  setTokenReportHandler(handler: any) {
    setTokenReportHandler(handler);
  },

  reportTokens(usage?: any) {
    reportTokens(usage);
  },

  setGatewayMode(enabled: boolean) {
    updateGatewayMode(enabled);
  },

  isUsingThirdPartyGateway() {
    return useThirdPartyGateway;
  },

  getFinanceData() {
    return {
      balance: 1000,
      dailyUsage: 0,
    };
  },

  parseJsonSafely(text: string): any {
    return parseJsonSafely(text);
  },

  isPermissionError(err: any): boolean {
    return isPermissionError(err);
  },

  isQuotaError(err: any): boolean {
    return isQuotaError(err);
  },

  isRateLimitError(err: any): boolean {
    return isRateLimitError(err);
  },

  formatError(err: any): string {
    return formatError(err);
  },

  analyzeImageWithKeywords,
  compressImage,
  cropImageToRatio,
  applyWatermark,
  enhancePrompt,
  generateImage,
  analyzeImage,
  generateReversePrompt,
  chat,
  getVideoModelCapabilities,
  generateVideo
};
