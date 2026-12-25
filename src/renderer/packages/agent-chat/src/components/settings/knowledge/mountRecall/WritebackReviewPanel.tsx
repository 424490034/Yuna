// info 回写待审核候选与回写任务管理面板
import { useCallback, useState } from 'react';
import { Button, Empty, Segmented, message } from 'antd';
import { CheckOutlined, CloseOutlined, EditOutlined, ReloadOutlined } from '@ant-design/icons';
import type {
  KnowledgeWritebackAction,
  KnowledgeWritebackCandidateStatus,
  KnowledgeWritebackCandidateView,
  KnowledgeWritebackJobStatus,
} from '../../../../apis/knowledgeWriteback';
import type { ReviewAdminController } from './useReviewAdmin';
import { CandidateEditModal } from './CandidateEditModal';

// info 面板入参
export interface WritebackReviewPanelProps {
  /** 审核/任务数据控制器 */
  controller: ReviewAdminController;
}

// info 状态文案
const STATUS_LABEL: Record<KnowledgeWritebackCandidateStatus, string> = {
  pending: '待审核',
  approved: '已通过',
  rejected: '已拒绝',
};

// info 动作文案
const ACTION_LABEL: Record<KnowledgeWritebackAction, string> = {
  create: '新建文档',
  append: '追加内容',
  revise: '修订原文',
  conflict: '冲突待处理',
};

// info 任务状态文案
const JOB_LABEL: Record<KnowledgeWritebackJobStatus, string> = {
  queued: '排队中',
  running: '处理中',
  completed: '已完成',
  skipped: '已跳过',
  failed: '失败',
};

// info 时间格式化
function formatTime(value: number): string {
  if (!value) {
    return '—';
  }
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

/** 回写审核与任务面板 */
export function WritebackReviewPanel(props: WritebackReviewPanelProps) {
  const { controller } = props;
  const [editTarget, setEditTarget] = useState<KnowledgeWritebackCandidateView | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  /** 通过候选 */
  const approve = useCallback(
    async (candidate: KnowledgeWritebackCandidateView): Promise<void> => {
      try {
        await controller.review({ id: candidate.id, decision: 'approve' });
        message.success('候选已通过并写入');
      } catch {
        message.error('审核未完成：请查看候选的审核说明（可能为冲突或版本变化）');
      }
    },
    [controller],
  );

  /** 拒绝候选 */
  const reject = useCallback(
    async (candidate: KnowledgeWritebackCandidateView): Promise<void> => {
      try {
        await controller.review({ id: candidate.id, decision: 'reject' });
        message.success('候选已拒绝');
      } catch {
        message.error('拒绝失败，请重试');
      }
    },
    [controller],
  );

  /** 提交编辑后通过 */
  const submitEdited = useCallback(
    async (edited: { title?: string; markdown?: string }): Promise<void> => {
      if (!editTarget) {
        return;
      }
      setEditSaving(true);
      try {
        await controller.review({ id: editTarget.id, decision: 'approve', edited });
        message.success('候选已编辑并通过');
        setEditTarget(null);
      } catch {
        message.error('编辑后通过失败：请查看候选审核说明');
      } finally {
        setEditSaving(false);
      }
    },
    [controller, editTarget],
  );

  /** 重试失败任务 */
  const retryJob = useCallback(
    async (id: string): Promise<void> => {
      try {
        await controller.retryJob(id);
        message.success('任务已重新排队');
      } catch {
        message.error('重试失败，请稍后再试');
      }
    },
    [controller],
  );

  return (
    <div className="ref-kb-review-panel">
      <div className="ref-kb-mount-toolbar">
        <Segmented
          value={controller.status}
          onChange={(value) => controller.setStatus(value as KnowledgeWritebackCandidateStatus)}
          options={[
            { label: '待审核', value: 'pending' },
            { label: '已通过', value: 'approved' },
            { label: '已拒绝', value: 'rejected' },
          ]}
        />
        <Button
          icon={<ReloadOutlined />}
          title="刷新候选与任务"
          aria-label="刷新候选与任务"
          loading={controller.loadingCandidates || controller.loadingJobs}
          onClick={() => {
            void controller.refreshCandidates().catch(() => undefined);
            void controller.refreshJobs().catch(() => undefined);
          }}
        />
      </div>
      {controller.loadingCandidates ? (
        <div className="ref-kb-muted ref-kb-mount-loading">正在加载候选…</div>
      ) : controller.candidates.length === 0 ? (
        <Empty description={`暂无${STATUS_LABEL[controller.status]}候选`} />
      ) : (
        <div className="ref-kb-candidate-list">
          {controller.candidates.map((candidate) => {
            const pending = candidate.status === 'pending';
            const busy = controller.busyKey !== null;
            return (
              <div className="ref-kb-candidate-card" key={candidate.id}>
                <div className="ref-kb-candidate-head">
                  <div className="ref-kb-candidate-meta">
                    <span className="ref-kb-candidate-base">{candidate.baseName}</span>
                    <span className="ref-kb-candidate-action">{ACTION_LABEL[candidate.action]}</span>
                    <span className="ref-kb-candidate-status">{STATUS_LABEL[candidate.status]}</span>
                    <span className="ref-kb-muted">置信度 {Math.round(candidate.confidence * 100)}%</span>
                  </div>
                  <span className="ref-kb-muted">{formatTime(candidate.createdAt)}</span>
                </div>
                {candidate.title ? <div className="ref-kb-candidate-title">{candidate.title}</div> : null}
                <div className="ref-kb-candidate-reason">理由：{candidate.reason}</div>
                {candidate.reviewNote ? (
                  <div className="ref-kb-candidate-note">审核说明：{candidate.reviewNote}</div>
                ) : null}
                <pre className="ref-kb-candidate-body">{candidate.markdown}</pre>
                {pending ? (
                  <div className="ref-kb-candidate-actions">
                    <Button
                      type="primary"
                      size="small"
                      icon={<CheckOutlined />}
                      loading={controller.busyKey === `${candidate.id}:approve`}
                      disabled={busy}
                      onClick={() => void approve(candidate)}
                    >
                      通过
                    </Button>
                    <Button
                      size="small"
                      icon={<EditOutlined />}
                      disabled={busy}
                      onClick={() => setEditTarget(candidate)}
                    >
                      编辑后通过
                    </Button>
                    <Button
                      size="small"
                      danger
                      icon={<CloseOutlined />}
                      loading={controller.busyKey === `${candidate.id}:reject`}
                      disabled={busy}
                      onClick={() => void reject(candidate)}
                    >
                      拒绝
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <div className="ref-kb-job-section">
        <div className="ref-kb-candidate-title">回写任务</div>
        {controller.loadingJobs ? (
          <div className="ref-kb-muted ref-kb-mount-loading">正在加载任务…</div>
        ) : controller.jobs.length === 0 ? (
          <div className="ref-kb-muted">暂无回写任务</div>
        ) : (
          <div className="ref-kb-job-list">
            {controller.jobs.slice(0, 12).map((job) => (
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
                    onClick={() => void retryJob(job.id)}
                  >
                    重试
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      <CandidateEditModal
        open={editTarget !== null}
        candidate={editTarget}
        saving={editSaving}
        onCancel={() => {
          if (!editSaving) {
            setEditTarget(null);
          }
        }}
        onSubmit={submitEdited}
      />
    </div>
  );
}
