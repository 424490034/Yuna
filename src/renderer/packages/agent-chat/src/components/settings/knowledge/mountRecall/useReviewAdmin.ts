// info 回写审核与任务管理数据 hook
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useWritebackCandidateList,
  useWritebackCandidateReview,
  useWritebackJobList,
  useWritebackJobRetry,
  type KnowledgeWritebackCandidateStatus,
  type KnowledgeWritebackCandidateView,
  type KnowledgeWritebackJobView,
  type KnowledgeWritebackReviewInput,
} from '../../../../apis/knowledgeWriteback';

// info hook 入参
export interface UseReviewAdminParams {
  /** 弹窗是否打开 */
  open: boolean;
  /** 当前会话（过滤任务列表；缺省看最近任务） */
  threadId?: string | null;
}

// info hook 返回值
export interface ReviewAdminController {
  status: KnowledgeWritebackCandidateStatus;
  setStatus: (status: KnowledgeWritebackCandidateStatus) => void;
  candidates: KnowledgeWritebackCandidateView[];
  total: number;
  jobs: KnowledgeWritebackJobView[];
  loadingCandidates: boolean;
  loadingJobs: boolean;
  /** 进行中的动作键（候选 `${id}:${decision}` / 任务 `job:${id}`） */
  busyKey: string | null;
  refreshCandidates: (status?: KnowledgeWritebackCandidateStatus) => Promise<void>;
  refreshJobs: () => Promise<void>;
  review: (input: KnowledgeWritebackReviewInput) => Promise<void>;
  retryJob: (id: string) => Promise<void>;
}

/** 回写审核与任务数据 Hook */
export function useReviewAdmin(params: UseReviewAdminParams): ReviewAdminController {
  const { open, threadId } = params;
  const [status, setStatus] = useState<KnowledgeWritebackCandidateStatus>('pending');
  const [candidates, setCandidates] = useState<KnowledgeWritebackCandidateView[]>([]);
  const [total, setTotal] = useState(0);
  const [jobs, setJobs] = useState<KnowledgeWritebackJobView[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [, fetchCandidates] = useWritebackCandidateList();
  const [, fetchJobs] = useWritebackJobList();
  const [, reviewReq] = useWritebackCandidateReview();
  const [, retryReq] = useWritebackJobRetry();
  // info 请求函数 ref（effect 不依赖 useCallback 函数）
  const fetchCandidatesRef = useRef(fetchCandidates);
  const fetchJobsRef = useRef(fetchJobs);
  const reviewRef = useRef(reviewReq);
  const retryRef = useRef(retryReq);
  fetchCandidatesRef.current = fetchCandidates;
  fetchJobsRef.current = fetchJobs;
  reviewRef.current = reviewReq;
  retryRef.current = retryReq;

  /** 拉取指定状态的候选列表 */
  const refreshCandidates = useCallback(
    async (nextStatus?: KnowledgeWritebackCandidateStatus): Promise<void> => {
      setLoadingCandidates(true);
      try {
        const target = nextStatus ?? 'pending';
        const resp = await fetchCandidatesRef.current({
          data: { status: target, limit: 100, offset: 0 },
        });
        setCandidates(resp?.data?.items ?? []);
        setTotal(resp?.data?.total ?? 0);
      } finally {
        setLoadingCandidates(false);
      }
    },
    [],
  );

  /** 拉取回写任务列表 */
  const refreshJobs = useCallback(async (): Promise<void> => {
    setLoadingJobs(true);
    try {
      const resp = await fetchJobsRef.current({
        data: { ...(threadId ? { threadId } : {}), limit: 50 },
      });
      setJobs(resp?.data?.items ?? []);
    } finally {
      setLoadingJobs(false);
    }
  }, [threadId]);

  /** 打开弹窗时加载候选与任务 */
  useEffect(() => {
    if (!open) {
      return;
    }
    void refreshCandidates(status).catch(() => undefined);
    void refreshJobs().catch(() => undefined);
    // info 仅在打开/状态变化时触发；threadId 变化由父级重新打开弹窗覆盖
  }, [open, status, refreshCandidates, refreshJobs]);

  /** 审核候选并在完成后刷新列表 */
  const review = useCallback(
    async (input: KnowledgeWritebackReviewInput): Promise<void> => {
      setBusyKey(`${input.id}:${input.decision}`);
      try {
        await reviewRef.current({ data: input });
        await Promise.all([refreshCandidates(status), refreshJobs()]);
      } finally {
        setBusyKey(null);
      }
    },
    [refreshCandidates, refreshJobs, status],
  );

  /** 重试失败任务并刷新 */
  const retryJob = useCallback(
    async (id: string): Promise<void> => {
      setBusyKey(`job:${id}`);
      try {
        await retryRef.current({ data: { id } });
        await refreshJobs();
      } finally {
        setBusyKey(null);
      }
    },
    [refreshJobs],
  );

  return {
    status,
    setStatus,
    candidates,
    total,
    jobs,
    loadingCandidates,
    loadingJobs,
    busyKey,
    refreshCandidates,
    refreshJobs,
    review,
    retryJob,
  };
}
