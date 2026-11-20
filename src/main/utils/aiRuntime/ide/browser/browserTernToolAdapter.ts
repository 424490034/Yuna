// info Tern 工具桥可选适配器：按环境与探测结果显式解析真实会话
// info 不可用时只返回能力快照，不建连、不进入默认引擎集合、不回退其他通道

import { type TernCapability } from './browserTernCore';
import {
  resolveTernBrowserApi,
  type TernBrowserApiInput,
} from './browserTernAdapter';
import { createTernToolBridge } from './browserTernToolCore';
import { type TernToolBridge } from './browserTernToolTypes';

export type {
  TernToolAction,
  TernToolBridge,
  TernToolError,
  TernToolErrorCode,
  TernToolFailure,
  TernToolInput,
  TernToolListResult,
  TernToolResult,
  TernToolStatusResult,
  TernToolSuccess,
  TernToolTargetAction,
  TernToolTargetResult,
} from './browserTernToolTypes';

/** 工具桥解析结果 */
export interface TernToolResolution {
  /** Tern 能力快照 */
  capability: TernCapability;
  /** 仅在能力可用时存在的工具桥 */
  bridge?: TernToolBridge;
}

/** 按环境探测解析可选 Tern 工具桥 */
export async function resolveTernToolBridge(
  input: TernBrowserApiInput = {},
): Promise<TernToolResolution> {
  /** 已探测的真实会话解析结果 */
  const api = await resolveTernBrowserApi(input);
  if (!api.session) {
    return { capability: api.capability };
  }
  return { capability: api.capability, bridge: createTernToolBridge(api.session) };
}
