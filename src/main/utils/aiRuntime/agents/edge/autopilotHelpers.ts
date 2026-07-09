// info F41-Edge AI 引擎替换为 AutoPilot：快照变化检测辅助函数
// info 主进程直接 import autopilot-src 的 core 纯函数（computeSnapshotFingerprint/Diff）
// info 供 edgePageAgent 在 observe→think→act 循环中检测无效点击 + 页面变化摘要
// info 设计原则：
// info   - 纯函数，无副作用，便于单测
// info   - fingerprint 比对优先（O(1)），变化时再算 diff（O(n)）
// info   - 无效点击判定限定为交互动作（click/check/uncheck），避免只读动作误判

import {
  computeSnapshotFingerprint,
  computeSnapshotDiff,
} from './autopilot-src/core/shared/helpers';

/** 快照变化检测结果 */
export interface SnapshotChangeResult {
  /** 快照是否发生变化（fingerprint 不同） */
  changed: boolean;
  /** 当前快照指纹（供下一轮比较使用） */
  fingerprint: string;
  /** 差异描述文本（变化时携带，含 +/- 标注的树感知 diff） */
  diff?: string;
}

/** 被判定为「交互动作」的 DOM 动作（用于无效点击检测） */
const INTERACTIVE_ACTIONS = new Set(['click', 'check', 'uncheck']);

/**
 * 检测快照是否发生变化（基于 fingerprint 比对）。
 *
 * 策略：
 * - lastFingerprint 为 null（首轮）：视为变化（无基线，需建立认知）
 * - fingerprint 一致：未变化（可能为无效操作或纯只读动作）
 * - fingerprint 不同：变化，附带 computeSnapshotDiff 的树感知差异文本
 *
 * @param currentSnapshot  当前轮快照文本
 * @param lastFingerprint  上一轮指纹（首轮传 null）
 * @param lastSnapshot     上一轮快照文本（变化时用于算 diff，可选）
 */
export function detectSnapshotChange(
  currentSnapshot: string,
  lastFingerprint: string | null,
  lastSnapshot?: string,
): SnapshotChangeResult {
  const fingerprint = computeSnapshotFingerprint(currentSnapshot);

  // info 首轮无基线，直接建立指纹
  if (lastFingerprint === null) {
    return { changed: true, fingerprint };
  }

  const changed = fingerprint !== lastFingerprint;
  if (!changed) {
    return { changed: false, fingerprint };
  }

  // info 变化时算 diff（需提供上一轮快照文本）
  if (lastSnapshot) {
    const diffText = computeSnapshotDiff(lastSnapshot, currentSnapshot);
    return { changed: true, fingerprint, ...(diffText ? { diff: diffText } : {}) };
  }

  return { changed: true, fingerprint };
}

/**
 * 无效点击检测 — 执行了交互动作但快照未变化。
 *
 * 用于 edgePageAgent 循环中识别「点了但没效果」的情况，
 * 注入提示引导 AI 换目标（与原 page-agent 的 INEFFECTIVE_CLICK 语义一致）。
 *
 * @param action   执行的动作名
 * @param changed  快照是否变化
 */
export function isIneffectiveClick(action: string, changed: boolean): boolean {
  return INTERACTIVE_ACTIONS.has(action) && !changed;
}
