/**
 * 命令历史组件
 * 显示最近执行的命令历史记录
 */
import { useState } from 'react';
import { Button, Card, Tooltip } from 'antd';
import {
  ClockCircleOutlined,
  DeleteOutlined,
  ClearOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
} from '@ant-design/icons';
import { useCommandHistory } from '../../../../../hooks/useCommandHistory';
import { safeFormatDate } from '../../../../../lib/utils';

interface CommandHistoryProps {
  /** 命令点击回调 */
  onCommandClick?: (command: string) => void;
}

export function CommandHistory({ onCommandClick }: CommandHistoryProps) {
  const { history, clearHistory, removeHistory } = useCommandHistory();
  const [isExpanded, setIsExpanded] = useState(false);

  /** 显示的历史数量 */
  const displayCount = isExpanded ? history.length : 5;
  const displayHistory = history.slice(0, displayCount);

  if (history.length === 0) {
    return null;
  }

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-base font-medium text-foreground flex items-center gap-2">
          <ClockCircleOutlined />
          命令历史
          <span className="text-xs text-muted-foreground">
            ({history.length})
          </span>
        </h3>
        <Button
          variant="text"
          size="small"
          onClick={clearHistory}
          danger
          className="rounded-full text-xs"
        >
          <ClearOutlined style={{ marginRight: 4 }} />
          清空
        </Button>
      </div>

      <div className="space-y-2">
        {displayHistory.map((item) => (
          <div
            key={item.timestamp}
            className="flex items-center justify-between gap-2 p-2 rounded-lg hover:bg-muted/50 group"
          >
            {/* 命令内容 */}
            <div
              className="flex-1 cursor-pointer font-mono text-sm truncate"
              onClick={() => onCommandClick?.(item.command)}
              title={item.command}
            >
              <span className="text-muted-foreground mr-2">$</span>
              <span className="text-foreground">{item.command}</span>
            </div>

            {/* 状态和时间 */}
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {item.status === 'success' ? (
                <CheckCircleOutlined className="text-green-500" />
              ) : (
                <CloseCircleOutlined className="text-red-500" />
              )}
              <span>{safeFormatDate(item.timestamp, '-', (d) => d.toLocaleTimeString())}</span>
            </div>

            {/* 删除按钮 */}
            <Tooltip title="删除">
              <Button
                variant="text"
                size="small"
                onClick={() => removeHistory(item.timestamp)}
                className="opacity-0 group-hover:opacity-100 rounded-full"
                icon={<DeleteOutlined />}
              />
            </Tooltip>
          </div>
        ))}
      </div>

      {/* 展开/收起按钮 */}
      {history.length > 5 && (
        <Button
          variant="text"
          size="small"
          onClick={() => setIsExpanded(!isExpanded)}
          className="w-full mt-2 rounded-full"
        >
          {isExpanded ? '收起' : `查看全部 (${history.length})`}
        </Button>
      )}
    </Card>
  );
}
