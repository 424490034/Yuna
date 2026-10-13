/**
 * advisorNotes — advisor 旁注的线程级待投递缓冲（纯内存，无 IO）。
 *
 * 主轮结束由审阅体产出旁注后入缓冲；下一轮的 step 边界原子取出，
 * 注入为最新 user 消息（供主模型纠偏）。同线程按正文指纹去重，超限 blocker 优先保留。
 */
import { fingerprintAdvisorNote, type AdvisorNote } from './advisorCore';

/** 线程 → 待投递旁注（插入序即产序） */
const pendingByThread = new Map<string, AdvisorNote[]>();

/** 单线程待投递旁注上限 */
export const ADVISOR_PENDING_MAX = 8;

/** 超限截断：blocker 优先保留，其余保留最近若干，整体不超上限 */
function trimPending(notes: AdvisorNote[]): AdvisorNote[] {
  if (notes.length <= ADVISOR_PENDING_MAX) {
    return notes;
  }
  const blockers = notes.filter((note) => note.severity === 'blocker');
  const others = notes.filter((note) => note.severity !== 'blocker');
  const keepOthers = Math.max(0, ADVISOR_PENDING_MAX - Math.min(blockers.length, ADVISOR_PENDING_MAX));
  return [...blockers, ...others.slice(Math.max(0, others.length - keepOthers))].slice(0, ADVISOR_PENDING_MAX);
}

/** 入缓冲（同线程按正文指纹去重；超限截断） */
export function pushAdvisorNotes(threadId: string, notes: AdvisorNote[]): void {
  if (!threadId || notes.length === 0) {
    return;
  }
  const existing = pendingByThread.get(threadId) ?? [];
  const seen = new Set(existing.map((note) => fingerprintAdvisorNote(note.text)));
  for (const note of notes) {
    const fingerprint = fingerprintAdvisorNote(note.text);
    if (!fingerprint || seen.has(fingerprint)) {
      continue;
    }
    seen.add(fingerprint);
    existing.push(note);
  }
  pendingByThread.set(threadId, trimPending(existing));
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

/** 清除该线程缓冲（线程销毁） */
export function clearAdvisorNotes(threadId: string): void {
  pendingByThread.delete(threadId);
}

/** 格式化为注入消息（包裹标记，便于模型识别为系统旁注） */
export function formatAdvisorNotesMessage(notes: AdvisorNote[]): string {
  return ['<advisor-notes>', ...notes.map((note) => `${note.severity}: ${note.text}`), '</advisor-notes>'].join(
    '\n',
  );
}
