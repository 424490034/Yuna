// info 流式参数增量解析 - 使用 partial-json 解析不完整的 JSON 字符串

import { parse as parsePartialJson } from 'partial-json';

// info 降级方案 - 简单 try-catch JSON.parse
function fallbackParse(rawArgs: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(rawArgs);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

// info 解析流式参数 - 支持 partial-json 增量解析不完整 JSON
export function parseStreamingArgs(
  rawArgs: string,
): Record<string, unknown> | null {
  if (!rawArgs || rawArgs.trim().length === 0) {
    return null;
  }

  // info 尝试使用 partial-json 解析不完整的 JSON
  try {
    const parsed = parsePartialJson(rawArgs);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    // info 降级到普通 JSON.parse
    return fallbackParse(rawArgs);
  }
}
