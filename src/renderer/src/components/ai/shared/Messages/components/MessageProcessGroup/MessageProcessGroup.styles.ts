// MessageProcessGroup.styles — Process 折叠组样式
import styled from 'styled-components';
import { Radius } from '../../../../../../styles/Radius';
import { Spacing } from '../../../../../../styles/Spacing';
import { FontSize } from '../../../../../../styles/FontSize';

/** Process 折叠组头部工具栏 — 全部展开/收起按钮容器 */
export const ProcessHeaderToolbar = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
  margin-left: auto;
  margin-right: ${Spacing.XS};
`;

/** 展开/收起按钮 */
export const ProcessExpandButton = styled.button`
  background: transparent;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: ${FontSize.Small};
  padding: 2px 6px;
  border-radius: ${Radius.Small};
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
  transition: all 0.2s ease;

  &:hover {
    background: var(--edge-white-alpha-10);
    color: var(--text-primary);
  }
`;

/** Process 标题容器 — 撑满父容器 */
export const ProcessTitle = styled.div`
  display: flex;
  align-items: center;
  width: 100%;
`;

/** 子智能体输出容器 */
export const SubagentContainer = styled.div`
  margin-bottom: ${Spacing.SM};
`;
