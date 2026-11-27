/**
 * skillDedupCore — 会话内技能正文注入去重状态（线程级）。
 *
 * 同一线程内，同一技能的 SKILL.md 若已按相同版本（mtimeMs+size 指纹）注入过全文，
 * 后续触发只回短回执，避免长正文随轮重复计费。版本变化（文件被改写）视为新内容重新注入。
 * 线程删除时经 forgetThreadSkillBodyInjections 回收状态（防进程级注册表累积）。
 */

/** 技能正文版本指纹（stat 元组；同值视为同版本内容） */
export interface SkillBodyFingerprint {
  /** SKILL.md 最后修改时间（毫秒） */
  mtimeMs: number;
  /** SKILL.md 字节大小 */
  size: number;
}

/** 去重判定结果 */
export interface SkillBodyDedupResult {
  /** true=本线程已注入过同版本全文（本轮只回执） */
  duplicate: boolean;
  /** 首次注入发生的轮序号（调用方传入的轮序；判重时回报首次值） */
  injectedTurn: number;
}

/** 线程 →（SKILL.md 路径 → 版本指纹 + 首次注入轮） */
const threadInjections = new Map<string, Map<string, { fingerprint: string; turn: number }>>();

/** 指纹序列化键（mtime 精度毫秒 + 字节大小；同串即同版本） */
function fingerprintKey(fingerprint: SkillBodyFingerprint): string {
  return `${fingerprint.mtimeMs}:${fingerprint.size}`;
}

/**
 * 判定并登记一次技能全文注入：同线程同路径同指纹 → 判重（回执轮）；
 * 新路径 / 新版本 → 记录本轮为首次注入轮。
 * @param threadId 会话线程 id（缺省不判重——无线程归属无法去重）
 * @param filePath SKILL.md 绝对路径
 * @param fingerprint 版本指纹（mtimeMs+size）
 * @param turn 本轮轮序号（调用方提供的线程内单调序）
 * @returns 判重结果与首次注入轮
 */
export function checkSkillBodyInjection(
  threadId: string,
  filePath: string,
  fingerprint: SkillBodyFingerprint,
  turn: number,
): SkillBodyDedupResult {
  const key = fingerprintKey(fingerprint);
  let injections = threadInjections.get(threadId);
  if (!injections) {
    injections = new Map();
    threadInjections.set(threadId, injections);
  }
  const existing = injections.get(filePath);
  if (existing && existing.fingerprint === key) {
    return { duplicate: true, injectedTurn: existing.turn };
  }
  injections.set(filePath, { fingerprint: key, turn });
  return { duplicate: false, injectedTurn: turn };
}

/**
 * 回收线程去重状态（线程删除清理点调用；未知线程幂等）。
 * @param threadId 会话线程 id
 */
export function forgetThreadSkillBodyInjections(threadId: string): void {
  threadInjections.delete(threadId);
}
