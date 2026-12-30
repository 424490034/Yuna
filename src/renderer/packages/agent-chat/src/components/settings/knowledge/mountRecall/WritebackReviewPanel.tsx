// info 回写待审核候选与回写任务管理面板
import { useCallback, useState } from 'react';
import { Button, Segmented, message } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import type {
  KnowledgeWritebackCandidateStatus,
  KnowledgeWritebackCandidateView,
} from '../../../../apis/knowledgeWriteback';
import type { ReviewAdminController } from './useReviewAdmin';
import { CandidateEditModal } from './CandidateEditModal';
import { WritebackCandidateCarousel } from './WritebackCandidateCarousel';
import { WritebackJobList } from './WritebackJobList';

// info 面板入参
export interface WritebackReviewPanelProps {
  /** 审核/任务数据控制器 */
  controller: ReviewAdminController;
}

/** 回写审核与任务面板 */
export function WritebackReviewPanel(props: WritebackReviewPanelProps) {
  const { controller } = props;
  const [editTarget, setEditTarget] = useState<KnowledgeWritebackCandidateView | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  // info 审核或任务请求进行中时禁用筛选、刷新，避免旧状态结果回写覆盖当前筛选
  const busy = controller.busyKey !== null;
  // info 候选或任务加载中时禁用刷新，避免重复请求竞争
  const loading = controller.loadingCandidates || controller.loadingJobs;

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

  /** 打开候选编辑弹窗 */
  const openEditor = useCallback((candidate: KnowledgeWritebackCandidateView): void => {
    setEditTarget(candidate);
  }, []);

  /** 切换候选审核状态（请求进行中禁止切换） */
  const changeStatus = useCallback(
    (value: string | number): void => {
      if (busy || controller.loadingCandidates) {
        return;
      }
      controller.setStatus(value as KnowledgeWritebackCandidateStatus);
    },
    [busy, controller],
  );

  /** 刷新当前状态的候选与任务（请求进行中禁止重复刷新） */
  const refresh = useCallback((): void => {
    if (busy || loading) {
      return;
    }
    void controller.refreshCandidates(controller.status).catch(() => undefined);
    void controller.refreshJobs().catch(() => undefined);
  }, [busy, controller, loading]);

  return (
    <div className="ref-kb-review-panel">
      <div className="ref-kb-mount-toolbar">
        <Segmented
          value={controller.status}
          disabled={busy || controller.loadingCandidates}
          onChange={changeStatus}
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
          loading={loading}
          disabled={busy || loading}
          onClick={refresh}
        />
      </div>
      <WritebackCandidateCarousel
        controller={controller}
        onApprove={(candidate) => void approve(candidate)}
        onReject={(candidate) => void reject(candidate)}
        onEdit={openEditor}
      />

      <WritebackJobList controller={controller} onRetry={(id) => void retryJob(id)} />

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
