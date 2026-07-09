import { memo } from 'react';
import { Button } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import { SettingsCard } from '../SettingsCard';
import { SettingsRow } from '../SettingsRow';

// info 缓存清理卡片属性
interface FaviconCleanupCardProps {
  // info 全部清理加载状态
  cleanupLoading: boolean;
  // info 失败记录清理加载状态
  failedCleanupLoading: boolean;
  // info 清理全部缓存回调
  onCleanupAll: () => void;
  // info 清理失败记录回调
  onCleanupFailed: () => void;
}

// info 缓存清理卡片组件
export const FaviconCleanupCard = memo<FaviconCleanupCardProps>(
  ({ cleanupLoading, failedCleanupLoading, onCleanupAll, onCleanupFailed }) => {
    return (
      <SettingsCard
        title="缓存清理"
        description="手动触发清理以释放空间。LRU 自动清理每日执行一次。"
      >
        <SettingsRow
          title="清理失败记录"
          description="仅删除抓取失败(lastError 非空)的记录,保留有效缓存。"
          action={
            <Button
              danger
              icon={<DeleteOutlined />}
              loading={failedCleanupLoading}
              onClick={onCleanupFailed}
              size="small"
            >
              清理失败记录
            </Button>
          }
        />
        <SettingsRow
          title="清理全部缓存"
          description="按 LRU 策略清理过期且低频访问的记录(默认保留 5000 条)。"
          action={
            <Button
              danger
              icon={<DeleteOutlined />}
              loading={cleanupLoading}
              onClick={onCleanupAll}
              size="small"
              type="primary"
            >
              立即清理
            </Button>
          }
        />
      </SettingsCard>
    );
  },
);

FaviconCleanupCard.displayName = 'FaviconCleanupCard';
