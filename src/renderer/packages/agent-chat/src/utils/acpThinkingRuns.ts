// 思考 run 合并：把相邻思考块投影为单一展示 run，避免逐块独立成卡、各自计时

import type { AcpLiveBlock } from './acpStreamAdapter';

/** 合并后的思考展示 run */
export type AcpThinkingRun = {
  /** 稳定渲染键（取首块 id，后续分片不再改变折叠状态） */
  key: string;
  /** 合并的思考分片（顺序保留，供折叠块拼正文） */
  chunks: Array<{ id: string; text: string }>;
  /** 展示相位：末块未闭合为 thinking，否则 done */
  phase: 'thinking' | 'done';
  /** 累计思考秒数（各分片时长求和；进行中的末片按 now 计入） */
  elapsedSeconds: number;
};

/** 渲染项：思考 run 或原样块（非思考块作为切分边界） */
export type AcpRenderItem =
  | { type: 'thinking'; run: AcpThinkingRun }
  | { type: 'block'; block: AcpLiveBlock };

/**
 * 把相邻思考块合并为单个展示 run；正文/工具/计划/命令等非思考块作为切分边界。
 * 计时按各分片时长求和（进行中的末片按 now 计），相邻思考因此共享一条计时，
 * 不再拆成多张独立计时的卡片。
 * @param blocks ACP 实时块序列
 * @param now 当前时间戳（毫秒）
 * @returns 渲染项序列（思考 run 与切分块交替）
 */
export function groupAcpThinkingRuns(blocks: AcpLiveBlock[], now: number): AcpRenderItem[] {
  const items: AcpRenderItem[] = [];
  let openRun: AcpThinkingRun | undefined;
  // 当前 run 已累计的思考毫秒数
  let openMs = 0;

  /** 收束当前 run：写回累计计时后清空 */
  const closeRun = (): void => {
    if (!openRun) {
      return;
    }
    openRun.elapsedSeconds = openMs / 1000;
    openRun = undefined;
    openMs = 0;
  };

  for (const block of blocks) {
    if (block.type !== 'thinking') {
      closeRun();
      items.push({ type: 'block', block });
      continue;
    }
    const closed = block.endedAt != null;
    const end = closed ? block.endedAt! : now;
    const elapsedMs = Math.max(0, end - block.startedAt);
    if (!openRun) {
      openRun = {
        key: block.id,
        chunks: [{ id: block.id, text: block.text }],
        phase: closed ? 'done' : 'thinking',
        elapsedSeconds: 0,
      };
      items.push({ type: 'thinking', run: openRun });
      openMs = elapsedMs;
      continue;
    }
    openRun.chunks.push({ id: block.id, text: block.text });
    openRun.phase = closed ? 'done' : 'thinking';
    openMs += elapsedMs;
  }
  closeRun();
  return items;
}
