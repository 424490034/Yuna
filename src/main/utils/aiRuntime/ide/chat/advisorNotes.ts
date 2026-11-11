/**
 * advisorNotes — advisor 旁注的线程级待投递缓冲（纯内存，无 IO）。
 *
 * 主轮结束由审阅体产出旁注后入缓冲；下一轮的 step 边界原子取出，
 * 注入为最新 user 消息（供主模型纠偏）。同线程按正文指纹去重（缓冲内 + 跨轮已见），
 * 超限 blocker 优先保留（blocker 不受条数上限约束），其余保留最近若干。
 */
import { fingerprintAdvisorNote, type AdvisorNote } from './advisorCore';

/** 线程 → 待投递旁注（插入序即产序） */
const pendingByThread = new Map<string, AdvisorNote[]>();

/** 线程 → 已产出旁注指纹（跨轮去重：命中即不再重复产出/注入） */
const seenByThread = new Map<string, Set<string>>();

/** 单线程待投递旁注上限（blocker 不受此限） */
export const ADVISOR_PENDING_MAX = 8;

/** 单线程已见指纹上限（按插入序淘汰最旧，防长会话内存无界） */
export const ADVISOR_SEEN_MAX = 64;

/** 空指纹集（未产出过的线程共用） */
const EMPTY_FINGERPRINT_SET: ReadonlySet<string> = new Set();

/** 超限截断：保留全部 blocker，其余按最近填充至上限（blocker 不受条数上限约束） */
function trimPending(notes: AdvisorNote[]): AdvisorNote[] {
  if (notes.length <= ADVISOR_PENDING_MAX) {
    return notes;
  }
  const blockers = notes.filter((note) => note.severity === 'blocker');
  const others = notes.filter((note) => note.severity !== 'blocker');
  const keepOthers = Math.max(0, ADVISOR_PENDING_MAX - blockers.length);
  return [...blockers, ...others.slice(Math.max(0, others.length - keepOthers))];
}

/** 登记已产出旁注指纹（跨轮去重数据源；超上限按插入序淘汰最旧） */
function markSeen(threadId: string, notes: AdvisorNote[]): void {
  let set = seenByThread.get(threadId);
  if (!set) {
    set = new Set<string>();
    seenByThread.set(threadId, set);
  }
  for (const note of notes) {
    const fingerprint = fingerprintAdvisorNote(note.text);
    if (fingerprint) {
      set.add(fingerprint);
    }
  }
  while (set.size > ADVISOR_SEEN_MAX) {
    const oldest = set.values().next().value;
    if (oldest === undefined) {
      break;
    }
    set.delete(oldest);
  }
}

/** 读取该线程已产出的旁注指纹集（供审阅解析时跨轮去重；未产出过返回空集） */
export function advisorSeenFingerprints(threadId: string): ReadonlySet<string> {
  return seenByThread.get(threadId) ?? EMPTY_FINGERPRINT_SET;
}

/** 入缓冲（同线程按正文指纹去重；超限截断）+ 登记跨轮已见指纹 */
export function pushAdvisorNotes(threadId: string, notes: AdvisorNote[]): void {  if (!threadId || notes.length === 0) {
    return;
  }
  const existing = pendingByThread.get(threadId) ?? [];
  const seenPending = new Set(existing.map((note) => fingerprintAdvisorNote(note.text)));
  const seenBefore = seenByThread.get(threadId);
  for (const note of notes) {
    const fingerprint = fingerprintAdvisorNote(note.text);
    // info 缓冲内去重 + 跨轮已见去重（双保险；解析层已按 previouslySeen 过滤）
    if (!fingerprint || seenPending.has(fingerprint) || seenBefore?.has(fingerprint)) {
      continue;
    }
    seenPending.add(fingerprint);
    existing.push(note);
  }
  pendingByThread.set(threadId, trimPending(existing));
  markSeen(threadId, notes);
}

/** 仅登记已产出旁注指纹（旁注已直接落库、不进入待投递缓冲时使用） */
export function markAdvisorNotesSeen(threadId: string, notes: AdvisorNote[]): void {
  if (!threadId || notes.length === 0) {
    return;
  }
  markSeen(threadId, notes);
}

/** 原子取出该线程待投递旁注并清空（无则空数组） */
export function takeAdvisorNotes(threadId: string): AdvisorNote[] {
  const notes = pendingByThread.get(threadId);
  if (!notes || notes.length === 0) {
    return [];
  }
  pendingByThread.delete(threadId);
  return notes;
}

/**
 * 丢弃该线程暂存旁注（被取代的评审不得投递），并撤销其已见指纹，
 * 使欠账重审可重新报告最终结果中仍然存在的问题。
 * @returns 被丢弃的旁注（无则空数组）
 */
export function discardAdvisorNotes(threadId: string): AdvisorNote[] {
  const notes = pendingByThread.get(threadId);
  if (!notes || notes.length === 0) {
    pendingByThread.delete(threadId);
    return [];
  }
  pendingByThread.delete(threadId);
  const seen = seenByThread.get(threadId);
  if (seen) {
    for (const note of notes) {
      const fingerprint = fingerprintAdvisorNote(note.text);
      if (fingerprint) {
        seen.delete(fingerprint);
      }
    }
  }
  return notes;
}

/** 清除该线程缓冲与已见指纹（线程删除联动） */
export function clearAdvisorNotes(threadId: string): void {
  pendingByThread.delete(threadId);
  seenByThread.delete(threadId);
}

/** 格式化为注入消息（包裹标记，便于模型识别为系统旁注） */
export function formatAdvisorNotesMessage(notes: AdvisorNote[]): string {
  return ['<advisor-notes>', ...notes.map((note) => `${note.severity}: ${note.text}`), '</advisor-notes>'].join(
    '\n',
  );
}
