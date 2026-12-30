// info 回写任务列表（展示最近 12 条，失败任务可重试）
import { useMemo } from 'react';
import { Button } from 'antd';
import type { KnowledgeWritebackJobStatus } from '../../../../apis/knowledgeWriteback';
import type { ReviewAdminController } from './useReviewAdmin';
import { formatTime } from './writebackDisplay';

// info 任务列表入参
export interface WritebackJobListProps {
  /** 审核/任务数据控制器 */
  controller: ReviewAdminController;
  /** 重试失败任务 */
  onRetry: (id: string) => void;
}

// info 任务状态文案
const JOB_LABEL: Record<KnowledgeWritebackJobStatus, string> = {
  queued: '排队中',
  running: '处理中',
  completed: '已完成',
  skipped: '已跳过',
  failed: '失败',
};

/** 回写任务列表 */
export function WritebackJobList(props: WritebackJobListProps) {
  const { controller, onRetry } = props;
  // info 仅展示最近 12 条，避免任务区无限增高
  const visibleJobs = useMemo(() => controller.jobs.slice(0, 12), [controller.jobs]);

  return (
    <div className="ref-kb-job-section">
      <div className="ref-kb-candidate-title">回写任务</div>
      {controller.loadingJobs ? (
        <div className="ref-kb-muted ref-kb-mount-loading">正在加载任务…</div>
      ) : visibleJobs.length === 0 ? (
        <div className="ref-kb-muted">暂无回写任务</div>
      ) : (
        <div className="ref-kb-job-list">
          {visibleJobs.map((job) => (
            <div className="ref-kb-job-row" key={job.id}>
              <div className="ref-kb-job-main">
                <span className="ref-kb-candidate-status">{JOB_LABEL[job.status]}</span>
                <span className="ref-kb-muted">
                  尝试 {job.attempts}/{job.maxAttempts} · {formatTime(job.createdAt)}
                </span>
                {job.lastError ? (
                  <span className="ref-kb-candidate-note">错误：{job.lastError}</span>
                ) : null}
              </div>
              {job.status === 'failed' ? (
                <Button
                  size="small"
                  danger
                  loading={controller.busyKey === `job:${job.id}`}
                  disabled={controller.busyKey !== null}
                  onClick={() => onRetry(job.id)}
                >
                  重试
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
