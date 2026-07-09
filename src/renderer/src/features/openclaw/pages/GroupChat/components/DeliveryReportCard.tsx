/**
 * 交付报告卡片组件
 * 展示最终交付报告，提供采纳/修改/重新执行操作
 * 参照ChatDev 2.0的CEO确认和CrewAI的Task输出设计
 */
import React, { useCallback, useMemo } from 'react';
import {
  CheckCircleOutlined,
  EditOutlined,
  RedoOutlined,
} from '@ant-design/icons';
import { Button } from 'antd';
import styled from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useSummaryStore } from '../stores/summaryStore';
import { useSummaryAccept, useWorkflowRecordArchive } from '../../../apis';
import { useOrchestrationStore } from '../stores/orchestrationStore';
import type { AcceptanceAction, SummaryPhase } from '../types/summary';

/* 卡片容器 */
const CardWrapper = styled.div`
  padding: 16px;
  border-radius: 12px;
  border: 1px solid ${WhiteColor.BorderColorTwo};
  background: ${WhiteColor.White};
`;

/* 卡片头部 */
const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
`;

/* 卡片标题 */
const CardTitle = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextPrimary};
`;

/* 阶段标签 */
const PhaseTag = styled.span<{ $phase: SummaryPhase }>`
  font-size: ${FontSize.XSmall};
  padding: 2px 8px;
  border-radius: 4px;
  background: ${({ $phase }) =>
    $phase === 'accepted'
      ? '#52c41a'
      : $phase === 'awaiting_acceptance'
        ? WhiteColor.Primary
        : $phase === 'failed'
          ? WhiteColor.Error
          : WhiteColor.BorderColorTwo};
  color: ${WhiteColor.White};
`;

/* 报告内容区 */
const ReportContent = styled.div`
  padding: 12px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.02);
  margin-bottom: 12px;
  max-height: 300px;
  overflow-y: auto;
  font-size: ${FontSize.Small};
  color: ${WhiteColor.TextSecondary};
  line-height: 1.6;
  white-space: pre-wrap;
`;

/* 操作栏 */
const ActionsBar = styled.div`
  display: flex;
  gap: 8px;
  justify-content: flex-end;
`;

/* 操作栏 */
const PHASE_LABEL: Record<SummaryPhase, string> = {
  idle: '空闲',
  waiting_trigger: '等待触发',
  architect_merging: '架构师汇总中',
  pm_generating: '报告生成中',
  awaiting_acceptance: '等待验收',
  accepted: '已采纳',
  revision_requested: '已请求修改',
  failed: '汇总失败',
};

/* 组件属性 */
interface DeliveryReportCardProps {
  /* 任务ID */
  taskId: string;
  /* 房间ID */
  roomId: string;
}

/* 交付报告卡片组件 */
export const DeliveryReportCard: React.FC<DeliveryReportCardProps> = ({
  taskId,
  roomId,
}) => {
  /* Store */
  const currentSummary = useSummaryStore((s) => s.currentSummary);
  const architectSummary = useSummaryStore((s) => s.architectSummary);
  const deliveryReport = useSummaryStore((s) => s.deliveryReport);
  const architectStreamingText = useSummaryStore(
    (s) => s.architectStreamingText,
  );
  const pmStreamingText = useSummaryStore((s) => s.pmStreamingText);
  const showRevisionDialog = useSummaryStore((s) => s.showRevisionDialog);
  const updateSummaryPhase = useSummaryStore((s) => s.updateSummaryPhase);
  const archiveWorkflowRecord = useSummaryStore((s) => s.archiveWorkflowRecord);
  const upsertWorkflowRecord = useSummaryStore((s) => s.upsertWorkflowRecord);
  const currentSnapshot = useOrchestrationStore((s) => s.currentSnapshot);

  /* API */
  const [, summaryAcceptFetch] = useSummaryAccept();
  const [, workflowRecordArchiveFetch] = useWorkflowRecordArchive();

  /* 当前阶段 */
  const phase = currentSummary?.phase ?? 'idle';

  /* 展示文本 */
  const displayText = useMemo(() => {
    if (deliveryReport?.fullText) return deliveryReport.fullText;
    if (pmStreamingText) return pmStreamingText;
    if (architectSummary?.fullText) return architectSummary.fullText;
    if (architectStreamingText) return architectStreamingText;
    return '汇总进行中...';
  }, [
    deliveryReport,
    pmStreamingText,
    architectSummary,
    architectStreamingText,
  ]);

  /* 归档当前工作流 */
  const archiveAcceptedWorkflow = useCallback(
    async (acceptanceAction: AcceptanceAction) => {
      const nodeOutputs = Object.values(
        currentSnapshot?.execution.executions ?? {},
      )
        .filter((execution) =>
          ['completed', 'skipped', 'failed'].includes(execution.status),
        )
        .map((execution) => ({
          subTaskId: execution.subTaskId,
          title: execution.subTaskId,
          status:
            execution.status === 'skipped'
              ? ('skipped' as const)
              : execution.status === 'failed'
                ? ('failed' as const)
                : ('completed' as const),
          outputSummary: execution.resultSummary ?? '',
          completedAt: execution.completedAt,
        }));
      const record = archiveWorkflowRecord({
        roomId,
        taskId,
        input: displayText,
        nodeOutputs,
        orchestrationId: currentSnapshot?.id ?? null,
        summaryId: currentSummary?.id ?? null,
        acceptanceAction,
      });
      const result = await workflowRecordArchiveFetch({ data: { record } });
      if (result?.data?.success && result.data.data) {
        upsertWorkflowRecord(result.data.data);
      }
    },
    [
      archiveWorkflowRecord,
      currentSnapshot,
      currentSummary,
      displayText,
      roomId,
      taskId,
      upsertWorkflowRecord,
      workflowRecordArchiveFetch,
    ],
  );

  /* 采纳全部 */
  const handleAcceptAll = useCallback(async () => {
    const result = await summaryAcceptFetch({
      data: {
        taskId,
        action: 'accept_all',
        modifications: null,
        revisionFeedback: null,
        roomId,
      },
    });
    if (result?.data?.success) {
      updateSummaryPhase('accepted');
      await archiveAcceptedWorkflow('accept_all');
    }
  }, [
    taskId,
    roomId,
    summaryAcceptFetch,
    updateSummaryPhase,
    archiveAcceptedWorkflow,
  ]);

  /* 修改后采纳 */
  const handleAcceptWithMods = useCallback(async () => {
    const result = await summaryAcceptFetch({
      data: {
        taskId,
        action: 'accept_with_modifications',
        modifications: '用户修改',
        revisionFeedback: null,
        roomId,
      },
    });
    if (result?.data?.success) {
      updateSummaryPhase('accepted');
      await archiveAcceptedWorkflow('accept_with_modifications');
    }
  }, [
    taskId,
    roomId,
    summaryAcceptFetch,
    updateSummaryPhase,
    archiveAcceptedWorkflow,
  ]);

  /* 请求重新执行（传入当前任务ID） */
  const handleRevision = useCallback(() => {
    showRevisionDialog(taskId);
  }, [showRevisionDialog, taskId]);

  /* 是否等待验收 */
  const isAwaiting = phase === 'awaiting_acceptance';

  if (!currentSummary) return null;

  return (
    <CardWrapper>
      <CardHeader>
        <CheckCircleOutlined style={{ color: WhiteColor.Primary }} />
        <CardTitle>交付报告</CardTitle>
        <PhaseTag $phase={phase}>{PHASE_LABEL[phase]}</PhaseTag>
      </CardHeader>
      <ReportContent>{displayText}</ReportContent>
      {isAwaiting && (
        <ActionsBar>
          <Button icon={<RedoOutlined />} onClick={handleRevision}>
            重新执行
          </Button>
          <Button
            type="primary"
            icon={<EditOutlined />}
            onClick={handleAcceptWithMods}
          >
            修改后采纳
          </Button>
          <Button
            style={{ background: '#52c41a', borderColor: '#52c41a' }}
            type="primary"
            icon={<CheckCircleOutlined />}
            onClick={handleAcceptAll}
          >
            采纳全部
          </Button>
        </ActionsBar>
      )}
    </CardWrapper>
  );
};
