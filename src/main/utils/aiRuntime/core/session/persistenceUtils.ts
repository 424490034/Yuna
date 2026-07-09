// info persistenceUtils — 持久化工具函数集
// info 第四轮同步 A8：对齐 cherry-studio PersistenceBackend.ts 工具函数
// info 适配差异：yuan-platform MessagePart 仅含 text/file 类型，无 reasoning/tool 状态部分
// info 因此跳过 finalizeInterruptedParts（yuan-platform 无 stateful parts 可终结）
// info 保留 dropEmptyContentParts + statsFromTerminal（实际集成到 PersistenceListener）

import type { MessagePart } from './types';
import type { TokenUsage } from '../../../aiHelper/ai/feature/types';

// info 终态状态：success / paused / error
// info 对齐 cherry-studio PersistenceBackend 的 status 联合类型
export type TerminalStatus = 'success' | 'paused' | 'error';

// info statsFromTerminal 返回的更新补丁
// info 与 PersistenceBackend.updateMessage 的 patch 字段对齐
export interface StatsPatch {
  // info Token 用量（input/output/cached/reasoning/total）
  tokenUsage?: TokenUsage;
  // info 首 Token 时间戳（ms）
  firstTokenAt?: number;
  // info 完成时间戳（ms）
  completedAt?: number;
}

// info dropEmptyContentParts — 过滤空文本部分
// info AI SDK 累加器可能在步边界留下空文本部分，持久化会产生幽灵区块（零高度但占布局间距）
// info 仅过滤 text 类型（trim 后为空），保留 file 类型附件
// info 返回原数组引用当无过滤时（保持稳定 identity，匹配 cherry-studio 行为）
export function dropEmptyContentParts(parts: MessagePart[]): MessagePart[] {
  const filtered = parts.filter((part) => {
    if (part.type !== 'text') return true;
    return part.text.trim().length > 0;
  });
  return filtered.length === parts.length ? parts : filtered;
}

// info statsFromTerminal — 从计时信息和 Token 用量组合持久化补丁
// info 对齐 cherry-studio statsFromTerminal：投影 token 计数 + 时间度量
// info 适配差异：yuan-platform 直接将字段映射到 PersistentMessage（tokenUsage/firstTokenAt/completedAt）
// info cherry-studio 投影到独立 MessageStats 类型，yuan-platform 无此独立类型
// info tokenUsage 为 null/undefined 时跳过（流式过程中可能未收到 token-usage chunk）
export function statsFromTerminal(
  timings: { startedAt: number; firstTokenAt?: number; completedAt?: number },
  tokenUsage?: TokenUsage | null,
): StatsPatch {
  const patch: StatsPatch = {};

  // info Token 用量（收到 token-usage chunk 时填充）
  if (tokenUsage) {
    patch.tokenUsage = tokenUsage;
  }

  // info 首 Token 时间戳（首个 text-delta 到达时记录）
  if (timings.firstTokenAt) {
    patch.firstTokenAt = timings.firstTokenAt;
  }

  // info 完成时间戳（终态事件触发时记录）
  if (timings.completedAt) {
    patch.completedAt = timings.completedAt;
  }

  return patch;
}
