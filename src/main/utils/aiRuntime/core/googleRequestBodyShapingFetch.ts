/**
 * googleRequestBodyShapingFetch — Google 请求体整形 fetch 包装
 *
 * 三轴中的 omit-sampling 与 pin-max-output-tokens 需要改写出站 JSON 请求体，
 * 而 AI SDK 未把这两个字段暴露为 providerOptions，故在 fetch 层统一整形。
 * 仅当轴开启时才接管；缺省直接返回原 fetch，零行为变化。
 */

import {
  applyGoogleRequestBodyShaping,
  hasGoogleRequestBodyShaping,
  type GoogleRequestShapingAxes,
} from '../compat/googleRequestShapingCore';

/** 请求体整形 fetch 选项 */
export interface GoogleRequestBodyShapingFetchOptions {
  /** 被包装的底层 fetch（重试 / OAuth 信封等） */
  baseFetch?: typeof fetch;
  /** 三轴开关 */
  axes: GoogleRequestShapingAxes;
  /** 模型声明的输出上限（pin 轴使用） */
  modelMaxOutputTokens?: number;
}

/** 判定普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 构造 Google 请求体整形 fetch：解析出站 JSON、按三轴改写后转交底层 fetch。
 * 非 JSON / 解析失败 / 无改动时原样透传。
 * @param options 底层 fetch、三轴与模型输出上限
 * @returns 包装后的 fetch
 */
export function createGoogleRequestBodyShapingFetch(
  options: GoogleRequestBodyShapingFetchOptions,
): typeof fetch {
  const { baseFetch = fetch, axes, modelMaxOutputTokens } = options;
  if (!hasGoogleRequestBodyShaping(axes)) {
    return baseFetch;
  }

  return (async (
    input: string | URL | globalThis.Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const body = typeof init?.body === 'string' ? init.body : undefined;
    if (!body || !body.trimStart().startsWith('{')) {
      return baseFetch(input, init);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      return baseFetch(input, init);
    }
    if (!isRecord(parsed)) {
      return baseFetch(input, init);
    }

    const next = applyGoogleRequestBodyShaping({
      body: parsed,
      axes,
      ...(modelMaxOutputTokens !== undefined ? { modelMaxOutputTokens } : {}),
    });
    if (next === parsed) {
      return baseFetch(input, init);
    }
    return baseFetch(input, { ...init, body: JSON.stringify(next) });
  }) as typeof fetch;
}
