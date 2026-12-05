/**
 * toolRosterNoticeCore — 工具可用集跨轮差分提示的纯核心（无 IO）。
 *
 * 对比上一轮与本轮的工具名集合，产出 added/removed 差分，并渲染为
 * `<system-notice>` 文本（放在轮次上下文 user 侧，避免污染 system 稳定前缀）。
 */

/** 工具集合差分结果 */
export interface ToolRosterDelta {
  /** 本轮新增可用的工具名（升序） */
  added: string[];
  /** 本轮不再可用的工具名（升序） */
  removed: string[];
}

/**
 * 计算两轮工具名集合的差分。
 * @param previous 上一轮工具名（缺失视为空）
 * @param next 本轮工具名（缺失视为空）
 */
export function computeToolRosterDelta(
  previous: readonly string[] | undefined,
  next: readonly string[] | undefined,
): ToolRosterDelta {
  const prevSet = new Set((previous ?? []).map((name) => name.trim()).filter(Boolean));
  const nextSet = new Set((next ?? []).map((name) => name.trim()).filter(Boolean));
  const added: string[] = [];
  for (const name of nextSet) {
    if (!prevSet.has(name)) {
      added.push(name);
    }
  }
  const removed: string[] = [];
  for (const name of prevSet) {
    if (!nextSet.has(name)) {
      removed.push(name);
    }
  }
  added.sort();
  removed.sort();
  return { added, removed };
}

/**
 * 渲染工具集合变化提示；无变化返回空串。
 * @param delta 差分结果
 */
export function buildToolRosterNotice(delta: ToolRosterDelta): string {
  if (delta.added.length === 0 && delta.removed.length === 0) {
    return '';
  }
  const parts = ['Tool availability changed.'];
  if (delta.added.length > 0) {
    parts.push(`Now available: ${delta.added.join(', ')}.`);
  }
  if (delta.removed.length > 0) {
    parts.push(`No longer available: ${delta.removed.join(', ')}.`);
  }
  parts.push(
    'This lists only what changed; any tool not named here is unaffected. Your current tool schema is authoritative for the full set.',
  );
  return `<system-notice>\n${parts.join(' ')}\n</system-notice>`;
}
