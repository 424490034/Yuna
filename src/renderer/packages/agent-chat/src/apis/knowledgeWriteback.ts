// info 知识回写候选审核与任务 API（nodeServer POST 通道）
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

// info 候选/任务类型（与主进程返回一致）
export type KnowledgeWritebackAction = 'create' | 'append' | 'revise' | 'conflict';
export type KnowledgeWritebackCandidateStatus = 'pending' | 'approved' | 'rejected';

// info 回写候选视图
export interface KnowledgeWritebackCandidateView {
  id: string;
  jobId: string;
  baseId: number;
  baseName: string;
  targetItemId: string | null;
  action: KnowledgeWritebackAction;
  title: string | null;
  markdown: string;
  oldText: string | null;
  reason: string;
  confidence: number;
  status: KnowledgeWritebackCandidateStatus;
  reviewNote: string;
  baseVersion: number | null;
  baseHash: string | null;
  sourceThreadId: string;
  sourceAssistantMessageId: string;
  appliedItemId: string | null;
  dedupeKey: string;
  createdAt: number;
  reviewedAt: number;
}

// info 回写任务状态
export type KnowledgeWritebackJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'skipped';

// info 回写任务视图
export interface KnowledgeWritebackJobView {
  id: string;
  threadId: string;
  assistantMessageId: string;
  status: KnowledgeWritebackJobStatus;
  attempts: number;
  maxAttempts: number;
  lastError: string;
  resultJson: string;
  createdAt: number;
  updatedAt: number;
}

// info 候选列表响应
export interface KnowledgeWritebackCandidateListResp {
  items: KnowledgeWritebackCandidateView[];
  total: number;
}

// info 候选审核入参
export interface KnowledgeWritebackReviewInput {
  id: string;
  decision: 'approve' | 'reject';
  edited?: { title?: string; markdown?: string; oldText?: string | null };
}

/** 拉取回写候选（按状态/知识库过滤） */
export const useWritebackCandidateList = () =>
  useRequest<
    KnowledgeWritebackCandidateListResp,
    {
      status?: KnowledgeWritebackCandidateStatus;
      baseId?: number;
      limit?: number;
      offset?: number;
    }
  >(
    { url: NodeIPCServerUrl.AIKnowledgeWritebackCandidateList, method: 'post' },
    { manual: true },
  );

/** 审核回写候选（通过/编辑后通过/拒绝） */
export const useWritebackCandidateReview = () =>
  useRequest<
    { candidate: KnowledgeWritebackCandidateView },
    KnowledgeWritebackReviewInput
  >(
    { url: NodeIPCServerUrl.AIKnowledgeWritebackCandidateReview, method: 'post' },
    { manual: true },
  );

/** 拉取回写任务列表 */
export const useWritebackJobList = () =>
  useRequest<
    { items: KnowledgeWritebackJobView[] },
    { threadId?: string; assistantMessageId?: string; limit?: number }
  >(
    { url: NodeIPCServerUrl.AIKnowledgeWritebackJobList, method: 'post' },
    { manual: true },
  );

/** 手动重试失败的回写任务 */
export const useWritebackJobRetry = () =>
  useRequest<{ job: KnowledgeWritebackJobView }, { id: string }>(
    { url: NodeIPCServerUrl.AIKnowledgeWritebackJobRetry, method: 'post' },
    { manual: true },
  );
