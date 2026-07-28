import React from 'react';
import { Typography } from 'antd';

interface AcpTurnTimingProps {
  durationMs: number;
  isRunning?: boolean;
}

/** 轮次计时展示组件，在助理消息旁显示耗时 */
export const AcpTurnTiming: React.FC<AcpTurnTimingProps> = ({ durationMs, isRunning }) => {
  const seconds = (durationMs / 1000).toFixed(1);
  return (
    <Typography.Text
      type="secondary"
      style={{ fontSize: 11, marginLeft: 8 }}
    >
      {isRunning ? `⏳ ${seconds}s` : `${seconds}s`}
    </Typography.Text>
  );
};