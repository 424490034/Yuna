// info XBubble 样式定义 — styled-components 样式组件
import styled from 'styled-components';
// 字体大小常量
import { FontSize } from '../../../../../../styles/FontSize';
// 字重常量
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 气泡头部容器 — 水平排列模型名/时间戳/token 信息
export const HeaderContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  margin-bottom: 4px;
  user-select: none;
`;

// info 模型名称 — 加粗、主文本色
export const ModelName = styled.span`
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
`;

// info 时间戳 — 次要文本色、半透明
export const Timestamp = styled.span`
  color: var(--text-secondary);
  opacity: 0.7;
`;

// info Token 用量信息 — 次要文本色、半透明
export const TokenInfo = styled.span`
  color: var(--text-secondary);
  opacity: 0.7;
`;

// info 分隔点 — 次要文本色、低透明度
export const HeaderDot = styled.span`
  color: var(--text-secondary);
  opacity: 0.4;
`;

// info 气泡底部容器
export const FooterContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
`;

// info 底部 Actions 容器 — hover 显隐控制（最后一条 assistant 消息始终可见）
// info $alwaysVisible 为 true 时强制常显（用于最后一条 assistant 消息）
export const FooterActions = styled.div<{ $alwaysVisible: boolean }>`
  flex: 1;
  min-width: 0;
  opacity: ${({ $alwaysVisible }) => ($alwaysVisible ? 1 : 0)};
  transition: opacity 0.2s;

  /* info 消息区域 hover 时显示 Actions */
  .ant-bubble:hover & {
    opacity: 1;
  }

  /* info 键盘聚焦时保持可见（无障碍 — 避免聚焦元素不可见） */
  &:focus-within {
    opacity: 1;
  }
`;