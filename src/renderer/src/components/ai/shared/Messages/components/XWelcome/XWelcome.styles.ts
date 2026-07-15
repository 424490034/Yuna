// info XWelcome 样式定义 — styled-components 样式组件
import styled from 'styled-components';
// 颜色常量
import { Color } from '../../../../../../styles/Color';
// 字体大小常量
import { FontSize } from '../../../../../../styles/FontSize';
// 字重常量
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 欢迎页外层容器 — 居中布局，填满父容器
export const WelcomeWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex: 1;
  width: 100%;
  height: 100%;
  padding: 32px 24px;
  overflow-y: auto;
  font-size: ${FontSize.Medium};
  color: ${Color.TextPrimary};
`;

// info Welcome 区域 — 限制最大宽度，居中对齐
export const WelcomeSection = styled.div`
  width: 100%;
  max-width: 720px;
  margin-bottom: 24px;
  font-weight: ${FontWeight.Regular};
`;

// info Prompts 区域 — 垂直排列各组 prompt
export const PromptsSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  max-width: 720px;
`;

// info 单个 Prompts 组容器
export const PromptGroupWrapper = styled.div`
  width: 100%;
`;
