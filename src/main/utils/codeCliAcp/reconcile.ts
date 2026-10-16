// info 配置自愈 Reconciler：期望（用户选择）vs 观测（CLI 上报）→ 最小幂等操作集
// info 纯函数便于表驱动测试；上限 8 动作防 CLI 配置异常导致操作风暴
// info SessionNotFound 由连接层结构化上抛触发重建（本层不处理连接错误）

import { normalizeRequestedMode, type ModeNormalizeContext } from './mode-normalize';

// info 对账操作
export type ReconcileOp =
  | { kind: 'setMode'; value: string }
  | { kind: 'setModel'; value: string };

// info 默认操作上限
const DEFAULT_MAX_ACTIONS = 8;

// info 模式归一化：先按 preset 数据做别名归一，再对 availableModes 做大小写不敏感匹配
function normalizeMode(requested: string, availableModes?: string[], ctx?: ModeNormalizeContext): string {
  const aliased = ctx ? normalizeRequestedMode(ctx, requested) : requested;
  if (!availableModes || availableModes.length === 0) {
    return aliased;
  }
  const lower = aliased.toLowerCase();
  const hit = availableModes.find((m) => m.toLowerCase() === lower);
  if (hit) {
    return hit;
  }
  // info 前缀匹配（部分 CLI 模式 id 带命名空间前缀）
  const prefixHit = availableModes.find((m) => m.toLowerCase().endsWith(`.${lower}`) || lower.endsWith(`.${m.toLowerCase()}`));
  return prefixHit ?? aliased;
}

// info 生成最小幂等对账操作集（desired null 表示未指定不生成操作；顺序：先模式后模型）
export function planReconcile(
  desired: { model?: string | null; mode?: string | null },
  observed: { model?: string | null; mode?: string | null },
  availableModes?: string[],
  maxActions: number = DEFAULT_MAX_ACTIONS,
  modeCtx?: ModeNormalizeContext,
): ReconcileOp[] {
  const ops: ReconcileOp[] = [];
  // info 模式对账（先处理模式：模式影响回合行为）
  if (desired.mode) {
    const normalized = normalizeMode(desired.mode, availableModes, modeCtx);
    if (normalized !== observed.mode) {
      ops.push({ kind: 'setMode', value: normalized });
    }
  }
  // info 模型对账
  if (desired.model && desired.model !== observed.model) {
    ops.push({ kind: 'setModel', value: desired.model });
  }
  // info 上限截断（防操作风暴）
  return ops.slice(0, maxActions);
}
