import styled, { keyframes } from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';

// info 旋转动画
const spin = keyframes`
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
`;

// info 状态颜色映射
const statusColors: Record<string, string> = {
  pending: Color.TextDesc,
  running: Color.Primary,
  done: Color.Success,
  error: Color.Error,
};

// info 工具指示器容器
export const ToolWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  margin: 4px 0;
  border-radius: 8px;
  background-color: ${Color.BackgroundSecondary};
  border: 1px solid ${Color.BorderColorTwo};
`;

// info 状态图标
export const StatusIcon = styled.span<{ $status: string }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  font-size: ${FontSize.Small};
  color: ${({ $status }) => statusColors[$status] ?? Color.TextDesc};

  ${({ $status }) =>
    $status === 'running'
      ? `animation: ${spin} 1.5s linear infinite;`
      : ''}
`;

// info 工具名称
export const ToolName = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextPrimary};
  font-weight: 500;
`;

// info 错误信息
export const ErrorText = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.Error};
  margin-left: auto;
`;
