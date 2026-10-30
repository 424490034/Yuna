/**
 * advisorDeltaSplitCore — 长 transcript 增量切分的纯核（无 IO）。
 *
 * 每线程记录上次审阅长度与锚点（末尾若干字节采样）：本次 transcript 在锚点
 * 边界上严格追加时只送审新增段（delta）；边界对不上/缩短/无新增时回退全量或跳过。
 */

/** 锚点字节数（边界校验用的末尾采样长度，字符数按 UTF-16 码元计） */
export const ADVISOR_DELTA_ANCHOR_BYTES = 512;

/** 切分模式：full=全量送审；delta=只送审新增段；skip=无新增跳过 */
export type AdvisorDeltaMode = 'full' | 'delta' | 'skip';

/** 切分结果 */
export interface AdvisorDeltaSplit {
  /** 切分模式 */
  mode: AdvisorDeltaMode;
  /** 送审片段（full=全文；delta=新增段；skip=空串） */
  segment: string;
}

/** 线程切分状态 */
interface DeltaState {
  /** 上次审阅的字符长度 */
  lastLength: number;
  /** 上次审阅末尾锚点（用于接缝校验） */
  anchor: string;
}

/** 线程 → 切分状态表 */
const stateByThread = new Map<string, DeltaState>();

/**
 * 按增量切分送审片段：边界锚点校验失败或长度缩短即回退全量，无新增即跳过。
 * @param threadId 线程标识
 * @param transcript 本轮完整 transcript
 */
export function splitAdvisorDelta(threadId: string, transcript: string): AdvisorDeltaSplit {
  const text = transcript ?? '';
  const state = stateByThread.get(threadId);
  // 登记本次全文状态（长度 + 末尾锚点采样）
  const store = (): void => {
    stateByThread.set(threadId, {
      lastLength: text.length,
      anchor: text.slice(Math.max(0, text.length - ADVISOR_DELTA_ANCHOR_BYTES)),
    });
  };
  // 无历史：全量送审并建立状态
  if (!state) {
    store();
    return { mode: 'full', segment: text };
  }
  // 长度缩短（rewind/重写）：回退全量
  if (text.length < state.lastLength) {
    store();
    return { mode: 'full', segment: text };
  }
  // 接缝校验：上次锚点必须原样出现在接缝处，否则视为重写回退全量
  const anchorStart = state.lastLength - state.anchor.length;
  if (text.slice(anchorStart, state.lastLength) !== state.anchor) {
    store();
    return { mode: 'full', segment: text };
  }
  // 无新增：跳过本轮审阅
  if (text.length === state.lastLength) {
    return { mode: 'skip', segment: '' };
  }
  // 严格追加：只送审新增段
  const segment = text.slice(state.lastLength);
  store();
  return { mode: 'delta', segment };
}

/** 清除线程切分状态（线程删除联动/测试复位） */
export function resetAdvisorDelta(threadId: string): void {
  stateByThread.delete(threadId);
}
