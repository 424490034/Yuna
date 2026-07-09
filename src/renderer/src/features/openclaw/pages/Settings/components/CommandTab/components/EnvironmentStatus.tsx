/**
 * 环境状态卡片组件
 * 显示 OpenClaw 环境检测状态
 */
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  ReloadOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import { Button } from '../../../../../components/ui/button';
import { Badge } from '../../../../../components/ui/badge';
import { Card } from '../../../../../components/ui/card';
import type { OpenClawEnvStatus } from '../../../../../types/cli-terminal';

interface EnvironmentStatusProps {
  /** 环境状态 */
  envStatus: OpenClawEnvStatus;
  /** 是否正在检测 */
  isChecking: boolean;
  /** 刷新回调 */
  onRefresh: () => void;
}

export function EnvironmentStatus({
  envStatus,
  isChecking,
  onRefresh,
}: EnvironmentStatusProps) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {/* 状态图标 */}
          {envStatus.available ? (
            <CheckCircleOutlined className="text-2xl text-green-500" />
          ) : (
            <CloseCircleOutlined className="text-2xl text-red-500" />
          )}

          {/* 状态信息 */}
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="text-base font-medium">
                OpenClaw {envStatus.version || '未检测到'}
              </span>
              {envStatus.available && (
                <Badge
                  variant="secondary"
                  className="rounded-full bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20 text-xs"
                >
                  已就绪
                </Badge>
              )}
              {!envStatus.available && !isChecking && (
                <Badge
                  variant="secondary"
                  className="rounded-full bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20 text-xs"
                >
                  不可用
                </Badge>
              )}
            </div>
            {envStatus.error && (
              <span className="text-sm text-red-500">{envStatus.error}</span>
            )}
          </div>
        </div>

        {/* 操作按钮 */}
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={isChecking}
            className="rounded-full h-8 px-4"
          >
            {isChecking ? (
              <LoadingOutlined style={{ fontSize: 14, marginRight: 6 }} spin />
            ) : (
              <ReloadOutlined style={{ fontSize: 14, marginRight: 6 }} />
            )}
            刷新
          </Button>
        </div>
      </div>
    </Card>
  );
}
