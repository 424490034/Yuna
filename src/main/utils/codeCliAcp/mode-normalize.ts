// info 模式归一：由 preset 数据驱动（不嗅探 backend 名称）
// info yolo/yoloNoSandbox 等别名 → 后端原生 mode id；codex 全访问别名归一到规范 id；空值原样返回

import { CodeCli } from '../../../shared/types/codeCli';

// info codex 全访问的规范 id
export const CODEX_CANONICAL_FULL_ACCESS_MODE = 'agent-full-access';
// info codex 全访问的兼容（旧）id
export const CODEX_LEGACY_FULL_ACCESS_MODE = 'full-access';

// info codex 全访问语义集合（含通用免确认别名）
const CODEX_FULL_ACCESS_SEMANTIC = new Set([
  CODEX_CANONICAL_FULL_ACCESS_MODE,
  CODEX_LEGACY_FULL_ACCESS_MODE,
  'yolo',
  'yoloNoSandbox',
]);

// info 免确认语义别名
const YOLO_ALIASES = new Set(['yolo', 'yoloNoSandbox']);

// info 归一上下文
export interface ModeNormalizeContext {
  // info CLI 标识
  cliId: string;
  // info 免确认模式对应的后端原生 mode id（缺省不映射，别名原样透传）
  yoloId?: string | null;
}

// info 是否 codex 后端
function isCodex(cliId: string): boolean {
  return cliId === CodeCli.OPENAI_CODEX;
}

// info 归一请求模式：按 preset 数据把别名映射为后端原生 id
export function normalizeRequestedMode(ctx: ModeNormalizeContext, mode: string): string {
  const trimmed = mode.trim();
  if (!trimmed) {
    return '';
  }
  // info codex 全访问语义 → yolo_id 或规范 id
  if (isCodex(ctx.cliId) && CODEX_FULL_ACCESS_SEMANTIC.has(trimmed)) {
    return ctx.yoloId ?? CODEX_CANONICAL_FULL_ACCESS_MODE;
  }
  // info 通用免确认别名 → yolo_id（无映射则透传）
  if (YOLO_ALIASES.has(trimmed) && ctx.yoloId) {
    return ctx.yoloId;
  }
  // info codex 历史 default/autoEdit → auto
  if (isCodex(ctx.cliId) && (trimmed === 'default' || trimmed === 'autoEdit')) {
    return 'auto';
  }
  return trimmed;
}

// info 归一请求模式并对可用值收敛（codex 全访问在规范/兼容 id 间择优）
export function normalizeRequestedModeForAvailable(
  ctx: ModeNormalizeContext,
  mode: string,
  availableValues: readonly string[],
): string {
  const trimmed = mode.trim();
  if (isCodex(ctx.cliId) && CODEX_FULL_ACCESS_SEMANTIC.has(trimmed)) {
    if (availableValues.includes(CODEX_CANONICAL_FULL_ACCESS_MODE)) {
      return CODEX_CANONICAL_FULL_ACCESS_MODE;
    }
    if (availableValues.includes(CODEX_LEGACY_FULL_ACCESS_MODE)) {
      return CODEX_LEGACY_FULL_ACCESS_MODE;
    }
  }
  return normalizeRequestedMode(ctx, mode);
}

// info 是否以 _meta 字段方式恢复会话（数据驱动：读 preset 行为策略）
export function agentUsesMetaResume(behaviorPolicy?: {
  sessionLoadViaMetaField?: boolean;
}): boolean {
  return behaviorPolicy?.sessionLoadViaMetaField === true;
}
