// info 知识回写候选审核接口（通过/编辑后通过/拒绝）
import { LogicFuncProps } from '../../../router';
import { createError } from '../../../../ai/errors/errors';
import { reviewWritebackCandidate } from '../../../../aiRuntime/ide/knowledge/knowledgeWritebackReview';
import type { ReviewWritebackCandidateInput } from '../../../../aiRuntime/ide/knowledge/knowledgeWritebackReview';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import type { AIKnowledgeWritebackCandidate } from '../../../types/ai/knowledgeType';

// info 请求参数
type Req = ReviewWritebackCandidateInput;
// info 响应
type Resp = { candidate: AIKnowledgeWritebackCandidate & { baseName?: string } };

/**
 * 审核回写候选；失败原因以 400 返回，候选保持待审核
 */
export default async function (props: LogicFuncProps<Resp, Req>): Promise<Resp> {
  const body = props.requestBody?.body ?? {};
  try {
    const candidate = await reviewWritebackCandidate({
      id: typeof body.id === 'string' ? body.id : '',
      decision: body.decision,
      ...(body.edited && typeof body.edited === 'object' ? { edited: body.edited } : {}),
    });
    const base = await AIKnowledgeStore.getKnowledgeDetail(candidate.baseId).catch(() => undefined);
    return { candidate: { ...candidate, ...(base?.name ? { baseName: base.name } : {}) } };
  } catch (error) {
    throw createError('INVALID_INPUT', error instanceof Error ? error.message : String(error), {
      statusCode: 400,
    });
  }
}
