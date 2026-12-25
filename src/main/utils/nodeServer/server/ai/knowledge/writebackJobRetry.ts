// info 知识回写任务手动重试接口
import { LogicFuncProps } from '../../../router';
import { createError } from '../../../../ai/errors/errors';
import { retryWritebackJob } from '../../../../aiRuntime/ide/knowledge/knowledgeWritebackQueue';
import type { AIKnowledgeWritebackJob } from '../../../types/ai/knowledgeType';

// info 请求参数
type Req = { id?: string };
// info 响应
type Resp = { job: AIKnowledgeWritebackJob };

/**
 * 手动重试失败的回写任务（重置为 queued 并重新调度）
 */
export default async function (props: LogicFuncProps<Resp, Req>): Promise<Resp> {
  const body = props.requestBody?.body ?? {};
  try {
    const job = await retryWritebackJob(typeof body.id === 'string' ? body.id : '');
    return { job };
  } catch (error) {
    throw createError('INVALID_INPUT', error instanceof Error ? error.message : String(error), {
      statusCode: 400,
    });
  }
}
