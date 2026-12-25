// info 知识库挂载列表接口（可选返回当前会话/项目解析后的有效挂载）
import { LogicFuncProps } from '../../../router';
import { KnowledgeMountStore } from '../../../store/ai/knowledgeMountStore';
import { resolveEffectiveMounts } from '../../../../aiRuntime/ide/knowledge/knowledgeMountService';
import type { AIKnowledgeMount } from '../../../types/ai/knowledgeType';
import type { EffectiveKnowledgeMount } from '../../../../aiRuntime/ide/knowledge/knowledgeMountCore';

// info 请求参数
type Req = { threadId?: string; workspaceRoot?: string };
// info 响应
type Resp = { mounts: AIKnowledgeMount[]; effective?: EffectiveKnowledgeMount[] };

/**
 * 列出全部挂载；携带 threadId 时同时返回解析后的有效挂载（含本轮不存在的显式项）
 */
export default async function (props: LogicFuncProps<Resp, Req>): Promise<Resp> {
  const body = props.requestBody?.body ?? {};
  const mounts = await KnowledgeMountStore.listKnowledgeMounts();
  const threadId = typeof body.threadId === 'string' ? body.threadId.trim() : '';
  if (!threadId) {
    return { mounts };
  }
  const workspaceRoot =
    typeof body.workspaceRoot === 'string' && body.workspaceRoot.trim()
      ? body.workspaceRoot
      : undefined;
  const effective = await resolveEffectiveMounts({ threadId, workspaceRoot });
  return { mounts, effective };
}
