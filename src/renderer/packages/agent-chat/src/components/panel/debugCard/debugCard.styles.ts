// info AgentDebugCard 样式（styled-components）：全部颜色取 var(--void-*) 主题令牌
// info 令牌取值：FontFamily/FontSize/FontWeight/Radius/Spacing，禁止硬编码颜色与内联样式

import styled from 'styled-components';
import { FontFamily } from '../../../vendor/renderer/packages/ide/src/styles/FontFamily';
import { FontSize } from '../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../../vendor/renderer/packages/ide/src/styles/Spacing';

/** 卡容器（10px 圆角 + 软边框卡片） */
export const Card = styled.div`
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Large};
  background: var(--void-bg-2);
  overflow: hidden;
`;

/** 头部行（点击收起/展开） */
export const Head = styled.button`
  display: flex;
  align-items: center;
  gap: ${Spacing.SM};
  width: 100%;
  padding: ${Spacing.SM} 10px;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;
  color: var(--void-fg-0);

  &:hover {
    background: var(--void-bg-3);
  }
`;

/** 状态点（运行中 accent / 已停止 fg-2 / 失败 status-error） */
export const StatusDot = styled.span<{ $tone: 'primary' | 'muted' | 'error' }>`
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: ${Radius.Full};
  background: ${(props) =>
    props.$tone === 'primary'
      ? 'var(--void-accent)'
      : props.$tone === 'error'
        ? 'var(--void-status-error)'
        : 'var(--void-fg-2)'};
`;

/** 摘要行（action 名 + 关键参数，超长省略，悬停 title 显全文） */
export const Summary = styled.span`
  flex: 1;
  min-width: 0;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--void-fg-0);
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
    props.$tone === 'primary'
      ? 'var(--void-accent)'
      : props.$tone === 'error'
        ? 'var(--void-status-error)'
        : 'var(--void-fg-2)'};
`;

/** 展开/收起提示 */
export const ToggleHint = styled.span`
  flex: none;
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-2);
`;

/** 内容区（分组渲染容器） */
export const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  padding: ${Spacing.SM} 10px 10px;
  border-top: 1px solid var(--void-border-soft);
`;

/** 分组标题 */
export const SectionTitle = styled.span`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: var(--void-fg-2);
`;

/** 键值行（session/flow 分组） */
export const KeyValueRow = styled.div`
  display: flex;
  align-items: baseline;
  gap: ${Spacing.SM};
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-0);
`;

/** 键名（弱化） */
export const KeyValueKey = styled.span`
  flex: none;
  min-width: 72px;
  color: var(--void-fg-2);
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
  color: var(--void-fg-2);
`;

/** 数据行 */
export const DataTableRow = styled.div`
  display: flex;
  gap: ${Spacing.SM};
  font-size: ${FontSize.XSmall};
  font-family: ${FontFamily.Mono};
  color: var(--void-fg-0);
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
  color: var(--void-fg-2);
`;

/** 变量树形行（缩进层级） */
export const TreeRow = styled.div<{ $depth: number }>`
  display: flex;
  gap: ${Spacing.SM};
  padding-left: ${(props) => props.$depth * 14}px;
  font-size: ${FontSize.XSmall};
  font-family: ${FontFamily.Mono};
  color: var(--void-fg-0);
  word-break: break-all;
`;

/** 等宽文本块（memory/text/fallback 兜底） */
export const MonoPre = styled.pre<{ $collapsed?: boolean }>`
  margin: 0;
  padding: ${Spacing.SM};
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Medium};
  background: var(--void-bg-1);
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  line-height: 1.6;
  color: var(--void-fg-1);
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
  color: var(--void-accent);
  cursor: pointer;
  &:hover {
    text-decoration: underline;
  }
`;
