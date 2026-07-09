import { memo, useMemo } from 'react';
import { Button, Tooltip } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import type { EdgeFaviconStatsResponse } from '../../../../../../../main/utils/nodeServer/types/edge/faviconCache';
import { SettingsCard } from '../SettingsCard';
import { SettingsRow } from '../SettingsRow';

// info 字节单位转换
const formatBytes = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
};

// info 缓存统计卡片属性
interface FaviconStatsCardProps {
  // info 统计数据
  stats: EdgeFaviconStatsResponse | null;
  // info 是否加载中
  statsLoading: boolean;
  // info 刷新回调
  onRefresh: () => void;
}

// info 缓存统计卡片组件
export const FaviconStatsCard = memo<FaviconStatsCardProps>(
  ({ stats, statsLoading, onRefresh }) => {
    // info 队列状态摘要
    const queueSummary = useMemo(() => {
      if (!stats?.taskQueue) {
        return '队列状态未知';
      }

      return `待处理 ${stats.taskQueue.pending} / 进行中 ${stats.taskQueue.running} / 今日完成 ${stats.taskQueue.completedToday}`;
    }, [stats?.taskQueue]);

    return (
      <SettingsCard
        title="Favicon 缓存统计"
        description="查看网站图标的本地缓存情况,自动按 LRU 策略清理过期数据。"
      >
        <SettingsRow
          title="缓存条数"
          description={`有效 ${stats?.validCount ?? 0} 条 / 失败 ${stats?.failedCount ?? 0} 条`}
          action={
            <Tooltip title="刷新统计">
              <Button
                icon={<ReloadOutlined />}
                loading={statsLoading}
                onClick={onRefresh}
                size="small"
              >
                刷新
              </Button>
            </Tooltip>
          }
        />
        <SettingsRow
          title="占用空间"
          description={`平均每条 ${stats?.avgBytes ?? 0} 字节`}
          action={<strong>{formatBytes(stats?.totalBytes ?? 0)}</strong>}
        />
        <SettingsRow
          title="最近 7 天抓取"
          description={`最早记录:${stats?.oldestRecordAt ? new Date(stats.oldestRecordAt).toLocaleString() : '无'}`}
          action={<strong>{stats?.recentFetchCount ?? 0} 次</strong>}
        />
        <SettingsRow title="任务队列状态" description={queueSummary} />
      </SettingsCard>
    );
  },
);

FaviconStatsCard.displayName = 'FaviconStatsCard';
