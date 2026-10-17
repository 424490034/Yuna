// info AgentDebugCard 样式（styled-components）：沿用 yuna panel 卡片视觉语言（CardBg + BorderColor + Radius.Medium）
// info 令牌取值：Color/FontSize/FontWeight/FontFamily/Radius/Spacing，禁止硬编码颜色与内联样式

import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontFamily } from '../../../../../styles/FontFamily';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { Radius } from '../../../../../styles/Radius';
import { Spacing } from '../../../../../styles/Spacing';

/** 卡容器（与 AgentChatTerminalCard 同语言） */
export const Card = styled.div`
  border: 1px solid ${Color.BorderColor};
  border-radius: ${Radius.Medium};
  background: ${Color.CardBg};
  overflow: hidden;
`;

/** 头部行（点击收起/展开） */
export const Head = styled.button`
  display: flex;
  align-items: center;
  gap: ${Spacing.SM};
  width: 100%;
  padding: ${Spacing.SM} ${Spacing.MD};
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;
`;

/** 状态点（运行中 Primary / 已停止 TextSecondary / 失败 Error） */
export const StatusDot = styled.span<{ $tone: 'primary' | 'muted' | 'error' }>`
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: ${Radius.Full};
  background: ${(props) =>
    props.$tone === 'primary' ? Color.Primary : props.$tone === 'error' ? Color.Error : Color.TextSecondary};
`;

/** 摘要行（action 名 + 关键参数，超长省略，悬停 title 显全文） */
export const Summary = styled.span`
  flex: 1;
  min-width: 0;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 状态徽标（语义色同状态点） */
export const StatusChip = styled.span<{ $tone: 'primary' | 'muted' | 'error' }>`
  flex: none;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${(props) =>
    props.$tone === 'primary' ? Color.Primary : props.$tone === 'error' ? Color.Error : Color.TextSecondary};
`;

/** 展开/收起提示 */
export const ToggleHint = styled.span`
  flex: none;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

/** 内容区（分组渲染容器） */
export const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  padding: ${Spacing.SM} ${Spacing.MD};
  border-top: 1px solid ${Color.BorderColor};
`;

/** 分组标题 */
export const SectionTitle = styled.span`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextSecondary};
`;

/** 键值行（session/flow 分组） */
export const KeyValueRow = styled.div`
  display: flex;
  align-items: baseline;
  gap: ${Spacing.SM};
  font-size: ${FontSize.XSmall};
  color: ${Color.TextPrimary};
`;

/** 键名（弱化） */
export const KeyValueKey = styled.span`
  flex: none;
  min-width: 72px;
  color: ${Color.TextSecondary};
`;

/** 值（等宽：路径/状态/数字） */
export const KeyValueValue = styled.span`
  font-family: ${FontFamily.Mono};
  word-break: break-all;
`;

/** 结构化表格 */
export const DataTable = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

/** 表头行 */
export const DataTableHead = styled.div`
  display: flex;
  gap: ${Spacing.SM};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextSecondary};
`;

/** 数据行 */
export const DataTableRow = styled.div`
  display: flex;
  gap: ${Spacing.SM};
  font-size: ${FontSize.XSmall};
  font-family: ${FontFamily.Mono};
  color: ${Color.TextPrimary};
  word-break: break-all;
`;

/** 可变宽列（按列比例伸缩） */
export const FlexCell = styled.span<{ $grow?: number }>`
  flex: ${(props) => props.$grow ?? 1};
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 固定窄列（行号/状态） */
export const FixedCell = styled.span`
  flex: none;
  color: ${Color.TextSecondary};
`;

/** 变量树形行（缩进层级） */
export const TreeRow = styled.div<{ $depth: number }>`
  display: flex;
  gap: ${Spacing.SM};
  padding-left: ${(props) => props.$depth * 14}px;
  font-size: ${FontSize.XSmall};
  font-family: ${FontFamily.Mono};
  color: ${Color.TextPrimary};
  word-break: break-all;
`;

/** 等宽文本块（memory/text/fallback 兜底） */
export const MonoPre = styled.pre<{ $collapsed?: boolean }>`
  margin: 0;
  padding: ${Spacing.SM};
  border: 1px solid ${Color.BorderColor};
  border-radius: ${Radius.Small};
  background: ${Color.Background};
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  line-height: 1.6;
  color: ${Color.TextPrimary};
  white-space: pre-wrap;
  word-break: break-all;
  max-height: ${(props) => (props.$collapsed ? '2.4em' : '320px')};
  overflow: ${(props) => (props.$collapsed ? 'hidden' : 'auto')};
`;

/** 长结果展开切换按钮 */
export const ExpandToggle = styled.button`
  align-self: flex-start;
  border: none;
  background: transparent;
  padding: 0;
  font-size: ${FontSize.XSmall};
  color: ${Color.Primary};
  cursor: pointer;
  &:hover {
    text-decoration: underline;
  }
`;
