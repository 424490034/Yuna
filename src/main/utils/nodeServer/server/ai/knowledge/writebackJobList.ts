// info 知识回写任务列表接口（状态行恢复与设置面板任务列表）
import { LogicFuncProps } from '../../../router';
import { KnowledgeWritebackJobStore } from '../../../store/ai/knowledgeWritebackJobStore';
import type { AIKnowledgeWritebackJob } from '../../../types/ai/knowledgeType';

// info 请求参数
type Req = { threadId?: string; assistantMessageId?: string; limit?: number };
// info 响应
type Resp = { items: AIKnowledgeWritebackJob[] };

/**
 * 按会话/助手消息查询回写任务（按时间倒序）
 */
export default async function (props: LogicFuncProps<Resp, Req>): Promise<Resp> {
  const body = props.requestBody?.body ?? {};
  const items = await KnowledgeWritebackJobStore.listWritebackJobs({
    ...(typeof body.threadId === 'string' && body.threadId.trim()
      ? { threadId: body.threadId.trim() }
      : {}),
    ...(typeof body.assistantMessageId === 'string' && body.assistantMessageId.trim()
      ? { assistantMessageId: body.assistantMessageId.trim() }
      : {}),
    ...(typeof body.limit === 'number' ? { limit: body.limit } : {}),
  });
  return { items };
}
