// info 回写候选单卡切换区（所有审核状态共用，左右按钮控制当前候选）
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Empty } from 'antd';
import {
  CheckOutlined,
  CloseOutlined,
  EditOutlined,
  LeftOutlined,
  RightOutlined,
} from '@ant-design/icons';
import type {
  KnowledgeWritebackCandidateView,
} from '../../../../apis/knowledgeWriteback';
import type { ReviewAdminController } from './useReviewAdmin';
import { ACTION_LABEL, STATUS_LABEL, formatTime } from './writebackDisplay';

// info 候选切换区入参
export interface WritebackCandidateCarouselProps {
  /** 审核/任务数据控制器 */
  controller: ReviewAdminController;
  /** 通过候选 */
  onApprove: (candidate: KnowledgeWritebackCandidateView) => void;
  /** 拒绝候选 */
  onReject: (candidate: KnowledgeWritebackCandidateView) => void;
  /** 编辑后通过候选 */
  onEdit: (candidate: KnowledgeWritebackCandidateView) => void;
}

/** 回写候选单卡切换区 */
export function WritebackCandidateCarousel(props: WritebackCandidateCarouselProps) {
  const { controller, onApprove, onReject, onEdit } = props;
  // info 当前查看的候选序号（列表缩短时按有效范围收敛）
  const [candidateIndex, setCandidateIndex] = useState(0);
  // info 接口返回的候选数量
  const candidateCount = controller.candidates.length;
  // info 当前有效序号
  const activeIndex = useMemo(
    () => (candidateCount === 0 ? 0 : Math.min(candidateIndex, candidateCount - 1)),
    [candidateCount, candidateIndex],
  );
  // info 当前展示的候选
  const activeCandidate = controller.candidates[activeIndex];
  // info 加载或请求期间禁用左右切换，避免 loading 跟随卡片切换
  const navigationDisabled = controller.loadingCandidates || controller.busyKey !== null;
  // info 是否存在上一张候选
  const canShowPrevious = !navigationDisabled && activeIndex > 0;
  // info 是否存在下一张候选
  const canShowNext = !navigationDisabled && activeIndex < candidateCount - 1;

  // info 筛选状态变化时回到第一张
  useEffect(() => {
    setCandidateIndex(0);
  }, [controller.status]);

  // info 候选数量收缩时收敛到有效序号
  useEffect(() => {
    setCandidateIndex((current) => (
      candidateCount === 0 ? 0 : Math.min(current, candidateCount - 1)
    ));
  }, [candidateCount]);

  /** 切到上一张候选 */
  const showPrevious = useCallback((): void => {
    setCandidateIndex((current) => {
      const validIndex = candidateCount === 0 ? 0 : Math.min(current, candidateCount - 1);
      return Math.max(0, validIndex - 1);
    });
  }, [candidateCount]);

  /** 切到下一张候选 */
  const showNext = useCallback((): void => {
    setCandidateIndex((current) => {
      const validIndex = candidateCount === 0 ? 0 : Math.min(current, candidateCount - 1);
      return Math.min(validIndex + 1, Math.max(0, candidateCount - 1));
    });
  }, [candidateCount]);

  // info 首屏加载时保留原有加载提示
  if (controller.loadingCandidates) {
    return <div className="ref-kb-muted ref-kb-mount-loading">正在加载候选…</div>;
  }

  // info 无候选时保留原有空状态
  if (candidateCount === 0 || !activeCandidate) {
    return <Empty description={`暂无${STATUS_LABEL[controller.status]}候选`} />;
  }

  // info 当前候选是否仍可审核
  const pending = activeCandidate.status === 'pending';
  // info 是否有审核动作正在执行
  const busy = controller.busyKey !== null;

  return (
    <div className="ref-kb-candidate-carousel">
      <div className="ref-kb-candidate-stage">
        <Button
          className="ref-kb-candidate-nav"
          shape="circle"
          icon={<LeftOutlined />}
          title="上一张候选"
          aria-label="上一张候选"
          disabled={!canShowPrevious}
          onClick={showPrevious}
        />
        <div className="ref-kb-candidate-card" key={activeCandidate.id}>
          <div className="ref-kb-candidate-head">
            <div className="ref-kb-candidate-meta">
              <span className="ref-kb-candidate-base">{activeCandidate.baseName}</span>
              <span className="ref-kb-candidate-action">
                {ACTION_LABEL[activeCandidate.action]}
              </span>
              <span className="ref-kb-candidate-status">
                {STATUS_LABEL[activeCandidate.status]}
              </span>
              <span className="ref-kb-muted">
                置信度 {Math.round(activeCandidate.confidence * 100)}%
              </span>
            </div>
            <span className="ref-kb-muted">{formatTime(activeCandidate.createdAt)}</span>
          </div>
          {activeCandidate.title ? (
            <div className="ref-kb-candidate-title">{activeCandidate.title}</div>
          ) : null}
          <div className="ref-kb-candidate-reason">理由：{activeCandidate.reason}</div>
          {activeCandidate.reviewNote ? (
            <div className="ref-kb-candidate-note">
              审核说明：{activeCandidate.reviewNote}
            </div>
          ) : null}
          <pre className="ref-kb-candidate-body">{activeCandidate.markdown}</pre>
          {pending ? (
            <div className="ref-kb-candidate-actions">
              <Button
                type="primary"
                size="small"
                icon={<CheckOutlined />}
                loading={controller.busyKey === `${activeCandidate.id}:approve`}
                disabled={busy}
                onClick={() => onApprove(activeCandidate)}
              >
                通过
              </Button>
              <Button
                size="small"
                icon={<EditOutlined />}
                disabled={busy}
                onClick={() => onEdit(activeCandidate)}
              >
                编辑后通过
              </Button>
              <Button
                size="small"
                danger
                icon={<CloseOutlined />}
                loading={controller.busyKey === `${activeCandidate.id}:reject`}
                disabled={busy}
                onClick={() => onReject(activeCandidate)}
              >
                拒绝
              </Button>
            </div>
          ) : null}
        </div>
        <Button
          className="ref-kb-candidate-nav"
          shape="circle"
          icon={<RightOutlined />}
          title="下一张候选"
          aria-label="下一张候选"
          disabled={!canShowNext}
          onClick={showNext}
        />
      </div>
      <div
        className="ref-kb-candidate-pager"
        aria-live="polite"
        aria-label={`第 ${activeIndex + 1} 张，共 ${candidateCount} 张`}
      >
        {activeIndex + 1} / {candidateCount}
      </div>
    </div>
  );
}
