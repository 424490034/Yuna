// info 助手消息下方知识回写状态行（点击打开待审核与任务面板；失败可重试）
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from 'antd';
import {
  useWritebackJobList,
  useWritebackJobRetry,
  type KnowledgeWritebackJobView,
} from '../../apis/knowledgeWriteback';
import { KnowledgeMountRecallModal } from '../settings/knowledge/mountRecall/KnowledgeMountRecallModal';

// info 组件入参
export interface KnowledgeWritebackStatusProps {
  /** 会话线程 ID */
  threadId: string;
  /** 助手消息 ID */
  messageId: string;
}

// info 结果摘要最小形状
interface WritebackSummaryLike {
  totals?: {
    written?: number;
    pending?: number;
    skipped?: number;
    rejectedSensitive?: number;
  };
}

// info 解析任务结果摘要（异常时返回 null）
function parseSummary(resultJson: string): WritebackSummaryLike | null {
  if (!resultJson) {
    return null;
  }
  try {
    const parsed = JSON.parse(resultJson) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as WritebackSummaryLike) : null;
  } catch {
    return null;
  }
}

// info 根据任务计算状态行文案（返回 null 表示无需展示）
function resolveStatusLabel(job: KnowledgeWritebackJobView): string | null {
  if (job.status === 'queued' || job.status === 'running') {
    return '知识库回写 · 处理中…';
  }
  if (job.status === 'failed') {
    return '知识库回写失败';
  }
  if (job.status === 'skipped') {
    return null;
  }
  const totals = parseSummary(job.resultJson)?.totals;
  const written = totals?.written ?? 0;
  const pending = totals?.pending ?? 0;
  if (pending > 0 && written > 0) {
    return `知识库回写 · 待审核 ${pending} · 已写入 ${written}`;
  }
  if (pending > 0) {
    return `知识库回写 · 待审核 ${pending}`;
  }
  if (written > 0) {
    return `知识库回写 · 已写入 ${written}`;
  }
  return null;
}

/** 助手消息下方知识回写状态行 */
export function KnowledgeWritebackStatus(props: KnowledgeWritebackStatusProps) {
  const { threadId, messageId } = props;
  const [job, setJob] = useState<KnowledgeWritebackJobView | null>(null);
  const [open, setOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [, fetchJobs] = useWritebackJobList();
  const [, retryJobReq] = useWritebackJobRetry();
  const fetchRef = useRef(fetchJobs);
  const retryRef = useRef(retryJobReq);
  fetchRef.current = fetchJobs;
  retryRef.current = retryJobReq;

  /** 按线程+消息拉取最新回写任务 */
  const load = useCallback(async (): Promise<void> => {
    if (!threadId || !messageId) {
      return;
    }
    try {
      const resp = await fetchRef.current({
        data: { threadId, assistantMessageId: messageId, limit: 1 },
      });
      setJob(resp?.data?.items?.[0] ?? null);
    } catch {
      // info 状态行查询失败不影响消息渲染
    }
  }, [threadId, messageId]);

  /** 初次挂载与消息切换时加载任务状态 */
  useEffect(() => {
    void load();
  }, [load]);

  /** 订阅主进程状态事件，按当前消息刷新 */
  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handler = (event: Event): void => {
      const detail = (event as CustomEvent<{ threadId?: string; assistantMessageId?: string }>).detail;
      if (detail?.threadId === threadId && detail?.assistantMessageId === messageId) {
        void load();
      }
    };
    window.addEventListener('yuna:knowledge-writeback-update', handler);
    return () => window.removeEventListener('yuna:knowledge-writeback-update', handler);
  }, [threadId, messageId, load]);

  /** 手动重试失败任务 */
  const retry = useCallback(async (): Promise<void> => {
    if (!job) {
      return;
    }
    setRetrying(true);
    try {
      await retryRef.current({ data: { id: job.id } });
      await load();
    } catch {
      // info 重试失败保留状态行，用户可稍后再试
    } finally {
      setRetrying(false);
    }
  }, [job, load]);

  if (!job) {
    return null;
  }
  const label = resolveStatusLabel(job);
  if (!label) {
    return null;
  }
  return (
    <div className="ref-kb-writeback-status-row">
      <button
        type="button"
        className="ref-kb-writeback-status"
        title="查看知识回写状态与待审核内容"
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
      {job.status === 'failed' ? (
        <Button
          size="small"
          danger
          loading={retrying}
          disabled={retrying}
          onClick={() => void retry()}
        >
          重试
        </Button>
      ) : null}
      {open ? (
        <KnowledgeMountRecallModal
          open={open}
          threadId={threadId}
          initialTab="review"
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}
