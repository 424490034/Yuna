import styled from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';

// info 上下文卡片容器 — 参考 cherry-studio card 样式
export const CardWrapper = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  background: var(--background-secondary);
  border: 0.5px solid var(--border-color);
  border-radius: 8px;
  margin-bottom: 8px;
`;

// info 卡片图标区域
export const CardIcon = styled.div`
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: ${FontSize.Medium};
  margin-top: 1px;
`;

// info 卡片内容区域
export const CardContent = styled.div`
  flex: 1;
  min-width: 0;
  font-size: ${FontSize.Small};
  color: var(--text-secondary);
  line-height: 1.5;
  word-break: break-all;
`;