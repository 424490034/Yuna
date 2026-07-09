/**
 * 策略预览对话框组件
 * 展示策略切换影响分析、变更历史、确认后执行切换
 * 参照CrewAI的Process枚举和AutoGen的SelectorGroupChat设计
 */
import React, { useCallback, useEffect } from 'react';
import { Modal } from 'antd';
import styled from 'styled-components';
import { useStrategyStore } from '../stores/strategyStore';
import { useStrategySwitch, useStrategyHistory } from '../../../apis';
import type { StrategyChangeRecord } from '../types/strategy';

const PreviewContent = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const ImpactList = styled.ul`
  margin: 4px 0;
  padding-left: 20px;
  font-size: 13px;
`;

const WarningTitle = styled.strong`
  color: hsl(var(--warning));
`;

const HistoryList = styled.div`
  max-height: 150px;
  overflow-y: auto;
  margin-top: 4px;
`;

const HistoryItem = styled.div`
  font-size: 12px;
  color: hsl(var(--muted-foreground));
  padding: 3px 0;
  border-bottom: 1px solid hsl(var(--border));
`;

/* 组件属性 */
interface StrategyPreviewDialogProps {
  /* 当前房间ID */
  roomId: string;
}

/* 策略预览对话框组件 */
export const StrategyPreviewDialog: React.FC<StrategyPreviewDialogProps> = ({
  roomId,
}) => {
  /* Store */
  const isPreviewDialogVisible = useStrategyStore(
    (s) => s.isPreviewDialogVisible,
  );
  const previewResult = useStrategyStore((s) => s.previewResult);
  const targetStrategyId = useStrategyStore((s) => s.targetStrategyId);
  const historyRecords = useStrategyStore((s) => s.historyRecords);
  const hidePreviewDialog = useStrategyStore((s) => s.hidePreviewDialog);
  const setCurrentStrategyId = useStrategyStore((s) => s.setCurrentStrategyId);
  const setHistoryRecords = useStrategyStore((s) => s.setHistoryRecords);

  /* API */
  const [, strategySwitchFetch] = useStrategySwitch();
  const [historyRes, historyFetch] = useStrategyHistory();

  /* 对话框可见时加载变更历史 */
  useEffect(() => {
    if (isPreviewDialogVisible && roomId) {
      historyFetch({ data: { roomId, pageSize: 10 } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPreviewDialogVisible, roomId]);

  /* 处理变更历史响应 */
  useEffect(() => {
    if (historyRes.data?.success && historyRes.data.data) {
      setHistoryRecords(
        historyRes.data.data.records,
        historyRes.data.data.total,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyRes.data]);

  /* 确认切换 */
  const handleConfirm = useCallback(async () => {
    if (!targetStrategyId) return;
    const result = await strategySwitchFetch({
      data: {
        roomId,
        targetStrategyId,
        switchMode: 'immediate',
        confirmed: true,
      },
    });
    if (result?.data?.success && result.data.data?.success) {
      setCurrentStrategyId(targetStrategyId);
      hidePreviewDialog();
    }
  }, [
    roomId,
    targetStrategyId,
    strategySwitchFetch,
    setCurrentStrategyId,
    hidePreviewDialog,
  ]);

  /* 取消 */
  const handleCancel = useCallback(() => {
    hidePreviewDialog();
  }, [hidePreviewDialog]);

  /* 影响分析 */
  const impact = previewResult?.impactAnalysis;
  const warnings = previewResult?.warnings ?? [];

  /* 格式化时间 */
  const formatTime = (ts: number): string => {
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
  };

  return (
    <Modal
      open={isPreviewDialogVisible}
      title="策略切换预览"
      onCancel={handleCancel}
      onOk={handleConfirm}
      okText="确认切换"
      cancelText="取消"
      width={520}
    >
      <PreviewContent>
        {/* 切换可行性 */}
        <div>
          <strong>可切换：</strong>
          {previewResult?.canSwitch
            ? '✅ 是'
            : `❌ ${previewResult?.cannotSwitchReason ?? '不可切换'}`}
        </div>

        {/* 影响分析 */}
        {impact && (
          <div>
            <strong>影响分析：</strong>
            <ImpactList>
              <li>受影响的进行中子任务：{impact.affectedRunningCount}</li>
              <li>等待队列中的子任务：{impact.pendingCount}</li>
              <li>
                预估时间变化：{impact.estimatedTimeDelta > 0 ? '+' : ''}
                {impact.estimatedTimeDelta}ms
              </li>
            </ImpactList>
          </div>
        )}

        {/* 风险提示 */}
        {warnings.length > 0 && (
          <div>
            <WarningTitle>风险提示：</WarningTitle>
            <ImpactList>
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ImpactList>
          </div>
        )}

        {/* 变更历史 */}
        {historyRecords.length > 0 && (
          <div>
            <strong>最近变更：</strong>
            <HistoryList>
              {historyRecords.map(
                (record: StrategyChangeRecord, idx: number) => (
                  <HistoryItem key={record.id ?? idx}>
                    {formatTime(record.changedAt)} {record.fromStrategyName} →{' '}
                    {record.toStrategyName}
                    {record.reason ? ` (${record.reason})` : ''}
                  </HistoryItem>
                ),
              )}
            </HistoryList>
          </div>
        )}
      </PreviewContent>
    </Modal>
  );
};
