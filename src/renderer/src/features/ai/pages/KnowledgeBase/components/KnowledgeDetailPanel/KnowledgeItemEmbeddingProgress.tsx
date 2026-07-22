// info 知识项嵌入进度显示组件
// info 在知识项列表中为每个正在索引进度的项显示实时进度条
import React from 'react';
import styled from 'styled-components';
import { Progress } from 'antd';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';

// info 进度数据类型
export interface EmbeddingProgressData {
  progress: number;
  message?: string;
  status: string;
}

type KnowledgeItemEmbeddingProgressProps = {
  progress: EmbeddingProgressData;
};

// info 进度状态对应的颜色映射
const PROGRESS_STATUS_COLORS: Record<string, string> = {
  preparing: '#108ee9',
  processing: '#108ee9',
  reading: '#2db7f5',
  embedding: '#87d068',
  completed: '#52c41a',
  failed: '#ff4d4f',
  running: '#108ee9',
};

// info 进度状态对应的文本映射
const PROGRESS_STATUS_TEXT: Record<string, string> = {
  preparing: '准备中',
  processing: '处理中',
  reading: '读取中',
  embedding: '嵌入中',
  completed: '已完成',
  failed: '失败',
  running: '运行中',
};

export const KnowledgeItemEmbeddingProgress = ({
  progress,
}: KnowledgeItemEmbeddingProgressProps) => {
  const { progress: percent, message, status } = progress;

  // info 计算进度条颜色
  const strokeColor =
    PROGRESS_STATUS_COLORS[status] || PROGRESS_STATUS_COLORS.processing;

  // info 获取状态文本
  const statusText = PROGRESS_STATUS_TEXT[status] || status;

  // info 完成或失败状态不显示进度条（由状态标签展示）
  if (percent >= 100 || status === 'completed' || status === 'failed') {
    return null;
  }

  return (
    <ProgressWrapper>
      <Progress
        percent={percent}
        strokeColor={strokeColor}
        size="small"
        format={(p) => message || `${p}%`}
        style={{ flex: 1 }}
      />
      <StatusText>
        {statusText}
      </StatusText>
    </ProgressWrapper>
  );
};

const ProgressWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  padding: 0 4px;
`;

const StatusText = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  white-space: nowrap;
  min-width: 32px;
  text-align: right;
`;