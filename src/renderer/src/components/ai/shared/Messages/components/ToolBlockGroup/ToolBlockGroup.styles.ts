// info ToolBlockGroup.styles — 工具调用组折叠组件样式
import styled from 'styled-components';
import { Spacing } from '../../../../../../styles/Spacing';
import { FontSize } from '../../../../../../styles/FontSize';

/** 工具调用组容器 — 嵌套在 Process 折叠组内部 */
export const ToolGroupContainer = styled.div`
  margin-top: ${Spacing.XS};
  width: 100%;
`;

/** 工具标题行 — 显示当前活动工具描述 */
export const ToolGroupHeader = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
  font-size: ${FontSize.Small};
  color: var(--text-secondary);
  cursor: pointer;
  user-select: none;
  padding: 2px 0;
  min-height: 28px;
`;

/** 工具标题内容 — 图标 + 文本 + 计时器 */
export const ToolGroupHeaderContent = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
  min-width: 0;
  overflow: hidden;
  flex: 1;
`;

/** 工具图标 */
export const ToolGroupIcon = styled.span`
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  color: var(--text-secondary);
  flex-shrink: 0;
`;

/** 工具标题文本 */
export const ToolGroupTitle = styled.span`
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 400;
  color: var(--text-secondary);
`;

/** 计时器文本 */
export const ToolGroupElapsed = styled.span`
  white-space: nowrap;
  color: var(--text-tertiary);
  font-size: ${FontSize.XSmall};
  flex-shrink: 0;
`;

/** 分隔符 */
export const ToolGroupSeparator = styled.span`
  color: var(--text-tertiary);
  opacity: 0.4;
  flex-shrink: 0;
`;

/** 加载动画点 */
export const LoadingDots = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: 2px;
`;

/** 工具列表内容区域 */
export const ToolGroupContent = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.XS};
  padding: ${Spacing.XS} 0;
`;

/** 单个工具项容器 */
export const ToolItemWrapper = styled.div`
  width: 100%;
`;

/** 折叠面板自定义样式 — 覆盖 antd Collapse 默认样式 */
export const StyledCollapsePanel = styled.div`
  .ant-collapse {
    background: transparent;
    border: none;
    border-radius: 0;
  }

  .ant-collapse > .ant-collapse-item {
    border-bottom: none;
  }

  .ant-collapse > .ant-collapse-item > .ant-collapse-header {
    align-items: center;
    padding: 2px 0;
    min-height: 28px;
    font-size: ${FontSize.Small};
    color: var(--text-secondary);
    background: transparent;
    border-radius: 0;
  }

  .ant-collapse > .ant-collapse-item > .ant-collapse-header .ant-collapse-header-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
  }

  .ant-collapse > .ant-collapse-item > .ant-collapse-content {
    border-top: none;
    background: transparent;
  }

  .ant-collapse > .ant-collapse-item > .ant-collapse-content > .ant-collapse-content-box {
    padding: 0;
  }
`;