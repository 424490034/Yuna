// info DAP Dock 面板样式：全部颜色取 var(--void-*) 主题令牌，字级/间距/圆角取共享令牌
// info 禁用内联样式与硬编码色值；布局以横向三栏 + 内部滚动为主，适配底栏高度

import styled from 'styled-components';
import { FontFamily } from '../../../../styles/FontFamily';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';

/** 面板根容器（背景透明：沿用底栏容器主题底色，避免明暗主题下出现色块接缝） */
export const DockRoot = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: transparent;
  color: var(--void-fg-0);
`;
/** 工具栏（动作按钮 + 会话信息） */
export const Toolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${Spacing.XS};
  padding: ${Spacing.XS} ${Spacing.SM};
  border-bottom: 1px solid var(--void-border-soft);
  background: var(--void-bg-1);
`;
/** 工具组（同组按钮紧凑排列） */
export const ToolbarGroup = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
`;
/** 工具组分隔线 */
export const ToolbarDivider = styled.span`
  width: 1px;
  height: 18px;
  background: var(--void-border-soft);
`;
/** 主内容区（横向三栏） */
export const DockBody = styled.div`
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
`;
/** 栏容器 */
export const Column = styled.div<{ $width?: string; $border?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.XSM};
  width: ${(props) => props.$width ?? 'auto'};
  min-width: 0;
  padding: ${Spacing.XS} ${Spacing.SM};
  overflow: auto;
  ${(props) => (props.$border ? 'border-left: 1px solid var(--void-border-soft);' : '')}
`;
/** 弹性栏 */
export const GrowColumn = styled(Column)`
  flex: 1;
`;
/** 区块标题行 */
export const SectionHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${Spacing.XS};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.SemiBold};
  color: var(--void-fg-2);
`;
/** 区块标题文本 */
export const SectionTitle = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
/** 空态/提示文本 */
export const EmptyHint = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-3);
  line-height: 1.5;
`;
/** 列表容器 */
export const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;
/** 可点击列表行 */
export const ListRow = styled.button<{ $active?: boolean }>`
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
  width: 100%;
  padding: ${Spacing.XS} ${Spacing.XSM};
  border: 1px solid ${(props) => (props.$active ? 'var(--void-accent)' : 'transparent')};
  border-radius: ${Radius.Small};
  background: ${(props) => (props.$active ? 'var(--void-bg-3)' : 'transparent')};
  color: var(--void-fg-0);
  font-size: ${FontSize.XSmall};
  text-align: left;
  cursor: pointer;

  &:hover {
    background: var(--void-bg-2);
  }
`;
/** 静态列表行 */
export const StaticRow = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
  padding: ${Spacing.XS} ${Spacing.XSM};
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-1);
`;
/** 行主文本（可省略） */
export const RowText = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
/** 弱化次要文本 */
export const MutedText = styled.span`
  flex: none;
  font-size: ${FontSize.XXSmall};
  color: var(--void-fg-3);
`;
/** 状态徽标 */
export const Badge = styled.span<{ $tone?: 'primary' | 'muted' | 'error' }>`
  flex: none;
  padding: 0 ${Spacing.XS};
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Full};
  font-size: ${FontSize.XXSmall};
  color: ${(props) =>
    props.$tone === 'primary'
      ? 'var(--void-accent)'
      : props.$tone === 'error'
        ? 'var(--void-status-error)'
        : 'var(--void-fg-2)'};
`;
/** 等宽文本 */
export const MonoText = styled.span`
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
/** 变量树行（按层级缩进） */
export const TreeRow = styled.div<{ $depth: number }>`
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
  padding: 1px ${Spacing.XS};
  padding-left: ${(props) => props.$depth * 14 + 4}px;
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XXSmall};
  color: var(--void-fg-0);
`;
/** 树展开按钮 */
export const ExpandButton = styled.button`
  flex: none;
  width: 14px;
  height: 14px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--void-fg-2);
  font-size: ${FontSize.XXSmall};
  line-height: 14px;
  cursor: pointer;

  &:hover {
    color: var(--void-accent);
  }
`;
/** 树行占位（无展开按钮时保持等宽缩进） */
export const TreeIndent = styled.span`
  flex: none;
  width: 14px;
`;
/** 等宽文本块（输出/求值结果） */
export const PreBlock = styled.pre`
  margin: 0;
  padding: ${Spacing.XS};
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Medium};
  background: var(--void-bg-1);
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XXSmall};
  line-height: 1.6;
  color: var(--void-fg-1);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 180px;
  overflow: auto;
`;
/** 求值输入行 */
export const InlineForm = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
  flex: 1;
  min-width: 200px;
`;
/** 求值输入框弹性容器 */
export const EvaluateField = styled.span`
  flex: 1;
  min-width: 0;
`;
/** 弹窗内容容器（复用 --void-* 令牌，不裸用 antd 默认外观） */
export const ModalBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.XS};
`;
/** 断点文件分组头 */
export const BreakpointFileHeader = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
  margin-top: ${Spacing.XS};
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XXSmall};
  color: var(--void-fg-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
/** 调试结果区容器 */
export const ResultBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.XSM};
  padding: ${Spacing.SM};
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Medium};
  background: var(--void-bg-1);
`;
