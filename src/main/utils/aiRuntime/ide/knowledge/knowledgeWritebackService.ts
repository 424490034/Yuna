/**
 * knowledgeWritebackService — 回写提取服务对外聚合入口
 *
 * 供 chatRpc / nodeServer 路由 / 测试统一从该模块导入：
 * 入队、后台 worker 调度、重试、审核、候选/任务查询辅助。
 */
export {
  enqueueTurnWriteback,
  initKnowledgeWritebackWorker,
  processDueWritebackJobs,
  retryWritebackJob,
  scheduleKnowledgeWritebackWorker,
  stopKnowledgeWritebackWorkerForTest,
  type EnqueueTurnWritebackInput,
  type EnqueueTurnWritebackResult,
} from './knowledgeWritebackQueue';
export { executeWritebackJob } from './knowledgeWritebackRunner';
export { reviewWritebackCandidate, type ReviewWritebackCandidateInput } from './knowledgeWritebackReview';
