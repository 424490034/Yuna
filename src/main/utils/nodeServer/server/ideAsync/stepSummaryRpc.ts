/**
 * stepSummaryRpc — 工具步一行摘要请求通道。
 *
 * 渲染层把一步工作的记录（助手发言 + 工具调用与结果）作为 digest 传入，
 * 主进程用小模型写一行摘要并清洗后返回；失败/超时不阻塞主流，返回 ok=false。
 */

import type { LogicFuncProps } from '../../router';
import { generateStepSummaryCaption } from '../../../aiRuntime/ide/chat/ideChatService';
import { normalizeStepCaption } from '../../../aiRuntime/ide/tiny/stepSummaryCore';

/** 请求体 */
export type IdeStepSummaryReq = {
  /** 步骤记录文本（必填） */
  digest?: string;
};

/** 响应体 */
export interface IdeStepSummaryResp {
  /** 是否成功 */
  ok: boolean;
  /** 清洗后的一行摘要（失败或缺内容时缺省） */
  caption?: string;
  /** 失败原因 */
  error?: string;
}

/** digest 长度上限：避免超长记录进入小模型调用 */
const DIGEST_MAX_CHARS = 6_000;

/** 处理摘要请求（单测可直接调用） */
export async function handleStepSummaryRpc(
  body: IdeStepSummaryReq,
): Promise<IdeStepSummaryResp> {
  const digest = typeof body.digest === 'string' ? body.digest.trim() : '';
  if (!digest) {
    return { ok: false, error: 'digest is required' };
  }
  try {
    const reply = await generateStepSummaryCaption(
      digest.length <= DIGEST_MAX_CHARS ? digest : digest.slice(0, DIGEST_MAX_CHARS),
    );
    const caption = normalizeStepCaption(reply);
    if (!caption) {
      return { ok: false, error: 'empty caption' };
    }
    return { ok: true, caption };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** /ide/step-summary/rpc — 工具步一行摘要 */
export default async function (props: LogicFuncProps<IdeStepSummaryReq, IdeStepSummaryResp>) {
  const body = (props?.requestBody?.body ?? {}) as IdeStepSummaryReq;
  return handleStepSummaryRpc(body);
}
