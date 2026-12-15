// info 能力工具通用 RPC 策略：超时余量换算与工具级失败结果转译（供外置浏览器使用）
import { IdeToolRpcError } from './clientTypes';

/** 能力动作缺省超时预算（秒） */
export const CAPABILITY_ACTION_DEFAULT_TIMEOUT_SEC = 120;

/** 能力动作超时预算上限（秒） */
export const CAPABILITY_ACTION_MAX_TIMEOUT_SEC = 300;

/** 能力调用 RPC 超时余量（毫秒）：主进程收口晚于上游动作预算，防合法长动作被判超时 */
export const CAPABILITY_RPC_TIMEOUT_MARGIN_MS = 10_000;

/** 读取能力入参里的动作超时秒数（非法或缺省值回落到缺省预算） */
function readCapabilityTimeoutSec(params: unknown): number {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return CAPABILITY_ACTION_DEFAULT_TIMEOUT_SEC;
  }
  const raw = (params as { timeout?: unknown }).timeout;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return CAPABILITY_ACTION_DEFAULT_TIMEOUT_SEC;
  }
  return Math.min(raw, CAPABILITY_ACTION_MAX_TIMEOUT_SEC);
}

/**
 * 解析能力调用的 RPC 超时（毫秒）
 * - 按模型入参 timeout（秒）换算，缺省 120s、上限 300s
 * - 额外加 10s 余量：主进程收口晚于上游动作预算，防长动作被主进程提前判超时
 */
export function resolveCapabilityRpcTimeoutMs(params: unknown): number {
  return readCapabilityTimeoutSec(params) * 1000 + CAPABILITY_RPC_TIMEOUT_MARGIN_MS;
}

/** 能力工具失败结果载荷（与 worker 成功载荷同形；isError=true 由结果转译层补 error: 前缀） */
export interface CapabilityToolErrorPayload {
  isError: true;
  content: Array<{ type: 'text'; text: string }>;
}

/**
 * 能力工具错误转译：仅工具级失败（TOOL_ERROR）转译为可读结果载荷
 * - 其余错误码（TIMEOUT / CRASHED / CANCELLED 等）返回 null，由调用方保持上抛语义
 */
export function toCapabilityToolErrorPayload(error: unknown): CapabilityToolErrorPayload | null {
  if (error instanceof IdeToolRpcError && error.code === 'TOOL_ERROR') {
    return { isError: true, content: [{ type: 'text', text: error.message }] };
  }
  return null;
}
