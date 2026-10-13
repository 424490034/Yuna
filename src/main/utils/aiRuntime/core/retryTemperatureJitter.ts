// info 重试轮次温度抖动（借鉴 IDE Harmony 泄漏重试思路：重试时 temperature + 0.05）
// info 重放同一请求（同温度）可能确定性复现同一错误，重试轮次微调温度可打破复现；
// info 仅重试轮次生效，首轮请求不动
import { isReasoningModelFixedTemperature } from './nativeRequestBody';
import { aiLogger } from '../../logger';

// info 温度抖动步长（与 IDE +0.05 一致）
const RETRY_TEMPERATURE_JITTER = 0.05;
// info OpenAI 系温度上限
const TEMPERATURE_MAX_OPENAI = 2;
// info Anthropic 系温度上限（官方 API 允许范围 [0, 1]）
const TEMPERATURE_MAX_ANTHROPIC = 1;

// info 判断 URL 是否为 Anthropic 系端点（官方域名或原生 /messages 路径），温度上限钳 1
// info @param url 完整请求 URL
// info @returns 是否按 Anthropic 上限处理
function isAnthropicEndpoint(url: string): boolean {
  return /anthropic/i.test(url) || /\/messages(\?|$)/.test(url);
}

// info 温度四舍五入到 2 位小数，规避 0.55 + 0.05 = 0.6000000000000001 类浮点噪声
// info @param value 抖动后的温度
// info @returns 保留 2 位小数的温度
function roundTemperature(value: number): number {
  return Math.round(value * 100) / 100;
}

// info 重试轮次温度抖动：解析 JSON 请求体，temperature += 0.05（按端点钳上限）后就地改写 init.body
// info 跳过条件：首轮（attempt <= 1）、body 非 JSON 字符串、非对象、无合法 temperature；
// info Anthropic extended thinking（body.thinking 存在）强制温度=1、推理模型（o 系/gpt-5）温度恒 1，
// info 两者抖动会直接 400，保持原值不抖动
// info @param url 完整请求 URL（判定 Anthropic 上限）
// info @param init fetch 初始化对象（body 为 JSON 字符串时就地改写）
// info @param attempt 当前重试轮次（从 1 计）
export function applyRetryTemperatureJitter(
  url: string,
  init: RequestInit,
  attempt: number,
): void {
  // info 仅重试轮次抖动，首轮不动
  if (attempt <= 1) return;
  // info body 必须是 JSON 字符串（FormData/ReadableStream 等直接跳过）
  if (typeof init.body !== 'string' || init.body.length === 0) return;

  // info JSON 解析失败（非 JSON body）→ 跳过，不强行实现
  let parsed: unknown;
  try {
    parsed = JSON.parse(init.body);
  } catch {
    return;
  }
  // info 仅处理 plain object 请求体
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
  const body = parsed as Record<string, unknown>;

  // info 无合法 temperature 字段（embedding 等请求）→ 跳过
  const temp = body.temperature;
  if (typeof temp !== 'number' || !Number.isFinite(temp)) return;

  // info Anthropic extended thinking 约束温度=1：抖动违反约束直接 400，保持 1
  if (body.thinking !== undefined) return;
  // info 推理模型（o1/o3/o4/gpt-5 系）温度恒 1：抖动后官方 API 400，保持 1
  if (
    isReasoningModelFixedTemperature(
      typeof body.model === 'string' ? body.model : '',
    )
  ) {
    return;
  }

  // info 按端点钳上限：Anthropic 上限 1，其余 OpenAI 系上限 2
  const maxTemp = isAnthropicEndpoint(url)
    ? TEMPERATURE_MAX_ANTHROPIC
    : TEMPERATURE_MAX_OPENAI;
  const jittered = roundTemperature(
    Math.min(roundTemperature(temp + RETRY_TEMPERATURE_JITTER), maxTemp),
  );
  // info 已达上限（如 Anthropic 温度 1）→ 抖不动，不重写 body
  if (jittered === temp) return;

  body.temperature = jittered;
  init.body = JSON.stringify(body);
  aiLogger.info(
    `[RetryTemperatureJitter] 重试轮次温度抖动: ${temp} → ${jittered}`,
  );
}
