// info 上下文窗口后缀处理模块
// info 处理 1M token 上下文窗口的模型标识后缀逻辑
// info 第三方 Anthropic 兼容后端（如代理服务）需要 [1m] 后缀才会启用百万级上下文
// info 官方端点由 SDK 原生管理上下文能力，无需追加后缀

import { aiLogger } from '../../../logger';

// info 模块日志实例
const logger = aiLogger;

// info Anthropic 官方 API 端点主机名
export const ANTHROPIC_OFFICIAL_HOST = 'api.anthropic.com';

// info 百万级上下文窗口阈值（>= 此值视为支持 1M 上下文）
export const CONTEXT_WINDOW_1M = 1_000_000;

// info [1m] 后缀的匹配正则（大小写不敏感）
const ONE_M_SUFFIX_PATTERN = /\[1m\]$/i;

// info 判断 baseUrl 是否指向 Anthropic 官方 API 端点
// info 官方端点由 Claude Code 自身管理模型能力，不追加后缀
// info 未提供 baseUrl 时视为官方默认端点（SDK 会回退到官方地址）
// info 使用 URL.hostname 精确匹配，防止 evil.com/api.anthropic.com 等绕过
// info 返回 true 表示为官方端点，无需追加 [1m] 后缀
export function isAnthropicOfficialHost(baseUrl?: string): boolean {
  // info 未提供 baseUrl，SDK 默认使用官方端点
  if (!baseUrl) {
    return true;
  }

  // info 通过 URL 解析提取 hostname 做精确比对
  try {
    const hostname = new URL(baseUrl).hostname;
    return hostname === ANTHROPIC_OFFICIAL_HOST;
  } catch {
    // info 无效 URL 保守判定为非官方端点
    logger.warn(
      `[ContextWindowSuffix] 无法解析 baseUrl，保守判定为非官方端点: ${baseUrl}`,
    );
    return false;
  }
}

// info 为模型名追加 [1m] 后缀（如需要）
// info 触发条件（同时满足）：
// info   1. 模型声明的上下文窗口 >= 1_000_000 tokens
// info   2. baseUrl 不是官方 Anthropic 端点（官方端点由 SDK 原生管理）
// info   3. 模型名尚未携带 [1m] 后缀（避免重复追加）
// info model 为空时原样返回（传入 undefined → 返回 undefined）
export function with1mSuffix(
  model: string | undefined,
  baseUrl: string | undefined,
  declaredContextWindow: number | undefined,
): string | undefined {
  // info 空模型名直接返回
  if (!model) {
    return model;
  }

  // info 已携带 [1m] 后缀则不重复追加
  if (ONE_M_SUFFIX_PATTERN.test(model)) {
    return model;
  }

  // info 未声明上下文窗口或窗口不足 1M，无需追加
  if (!declaredContextWindow || declaredContextWindow < CONTEXT_WINDOW_1M) {
    return model;
  }

  // info 官方端点由 SDK 原生管理上下文能力，不追加后缀
  if (isAnthropicOfficialHost(baseUrl)) {
    return model;
  }

  // info 第三方兼容后端：追加 [1m] 后缀以启用百万级上下文
  logger.info(
    `[ContextWindowSuffix] 为模型追加 [1m] 后缀: ${model}（declaredContextWindow=${declaredContextWindow}）`,
  );
  return `${model}[1m]`;
}
