// info XBubble 样式定义 — styled-components 样式组件
import styled from 'styled-components';
// 颜色常量
import { Color } from '../../../../../../styles/Color';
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
  color: ${Color.TextSecondary};
  margin-bottom: 4px;
  user-select: none;
`;

// info 模型名称 — 加粗、主文本色
export const ModelName = styled.span`
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
`;

// info 时间戳 — 次要文本色、半透明
export const Timestamp = styled.span`
  color: ${Color.TextSecondary};
  opacity: 0.7;
`;

// info Token 用量信息 — 次要文本色、半透明
export const TokenInfo = styled.span`
  color: ${Color.TextSecondary};
  opacity: 0.7;
`;

// info 分隔点 — 次要文本色、低透明度
export const HeaderDot = styled.span`
  color: ${Color.TextSecondary};
  opacity: 0.4;
`;

// info 气泡底部容器
export const FooterContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
`;
