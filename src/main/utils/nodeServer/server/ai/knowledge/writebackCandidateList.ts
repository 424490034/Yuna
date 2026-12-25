// info 知识回写候选列表接口（按状态/知识库分页）
import { LogicFuncProps } from '../../../router';
import { createError } from '../../../../ai/errors/errors';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { KnowledgeWritebackCandidateStore } from '../../../store/ai/knowledgeWritebackCandidateStore';
import type {
  AIKnowledgeWritebackCandidate,
  KnowledgeWritebackCandidateStatus,
} from '../../../types/ai/knowledgeType';

// info 请求参数
type Req = {
  status?: KnowledgeWritebackCandidateStatus;
  baseId?: number;
  limit?: number;
  offset?: number;
};
// info 响应（附库名便于展示）
type CandidateView = AIKnowledgeWritebackCandidate & { baseName: string };
type Resp = { items: CandidateView[]; total: number };

// info 合法状态
const VALID_STATUS: readonly KnowledgeWritebackCandidateStatus[] = ['pending', 'approved', 'rejected'];

/**
 * 列出待审核/历史回写候选并补全知识库名称
 */
export default async function (props: LogicFuncProps<Resp, Req>): Promise<Resp> {
  const body = props.requestBody?.body ?? {};
  if (body.status !== undefined && !VALID_STATUS.includes(body.status)) {
    throw createError('INVALID_INPUT', '候选状态非法', { statusCode: 400 });
  }
  if (body.baseId !== undefined && (typeof body.baseId !== 'number' || !Number.isInteger(body.baseId))) {
    throw createError('INVALID_INPUT', 'baseId 必须为整数', { statusCode: 400 });
  }
  const result = await KnowledgeWritebackCandidateStore.listWritebackCandidates({
    ...(body.status !== undefined ? { status: body.status } : {}),
    ...(body.baseId !== undefined ? { baseId: body.baseId } : {}),
    ...(typeof body.limit === 'number' ? { limit: body.limit } : {}),
    ...(typeof body.offset === 'number' ? { offset: body.offset } : {}),
  });
  // info 补全库名（同一库只查一次）
  const nameCache = new Map<number, string>();
  const items: CandidateView[] = [];
  for (const row of result.items) {
    let baseName = nameCache.get(row.baseId);
    if (baseName === undefined) {
      const base = await AIKnowledgeStore.getKnowledgeDetail(row.baseId).catch(() => undefined);
      baseName = base?.name ?? `知识库 #${row.baseId}`;
      nameCache.set(row.baseId, baseName);
    }
    items.push({ ...row, baseName });
  }
  return { items, total: result.total };
}
