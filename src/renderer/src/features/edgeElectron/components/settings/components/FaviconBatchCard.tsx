import { memo, useMemo } from 'react';
import { Button, Progress } from 'antd';
import { SyncOutlined } from '@ant-design/icons';
import type { FaviconBatchProgress } from '../../../../../features/edge/types/faviconBatch';
import { SettingsCard } from '../SettingsCard';
import { SettingsRow } from '../SettingsRow';

// info 批量重抓卡片属性
interface FaviconBatchCardProps {
  // info 批量任务ID
  batchTaskId: string | null;
  // info 批量任务进度
  batchProgress: FaviconBatchProgress | null;
  // info 批量任务启动中
  batchStarting: boolean;
  // info 触发批量重抓回调
  onBatchRefresh: () => void;
  // info 取消批量任务回调
  onCancelBatch: () => void;
}

// info 批量重抓卡片组件
export const FaviconBatchCard = memo<FaviconBatchCardProps>(
  ({ batchTaskId, batchProgress, batchStarting, onBatchRefresh, onCancelBatch }) => {
    // info 进度百分比
    const progressPercent = useMemo(() => {
      if (!batchProgress) {
        return 0;
      }

      return Math.round(
        (batchProgress.processed / Math.max(batchProgress.total, 1)) * 100,
      );
    }, [batchProgress]);

    // info 是否正在执行批量任务
    const isBatchRunning = batchTaskId !== null && batchProgress !== null;

    return (
      <SettingsCard
        title="批量重抓"
        description="对全部书签重新抓取 Favicon。耗时较长,可在进度面板查看实时状态。"
      >
        {isBatchRunning ? (
          <SettingsRow
            title={`任务进行中 (${batchProgress.processed}/${batchProgress.total})`}
            description={`成功 ${batchProgress.successCount} / 失败 ${batchProgress.failedCount}`}
            action={
              <Button onClick={onCancelBatch} size="small">
                取消任务
              </Button>
            }
          />
        ) : (
          <SettingsRow
            title="批量重抓全部书签"
            description="强制刷新所有书签的 Favicon 缓存,完成后通知将自动弹出。"
            action={
              <Button
                icon={<SyncOutlined />}
                loading={batchStarting}
                onClick={onBatchRefresh}
                size="small"
                type="primary"
              >
                开始重抓
              </Button>
            }
          />
        )}
        {isBatchRunning ? (
          <Progress percent={progressPercent} status="active" />
        ) : null}
      </SettingsCard>
    );
  },
);

FaviconBatchCard.displayName = 'FaviconBatchCard';
