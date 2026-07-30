// info FlowGraph 样式定义 — React Flow 画布容器
// info 容器提供 overflow:hidden + 相对定位，React Flow 管理内部画布

import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';

/** 流图容器 — React Flow 画布外层 */
export const FlowContainer = styled.div`
  position: relative;
  overflow: hidden;
  border-radius: 8px;
  background: var(--background-primary);
  width: 100%;
  height: 100%;
  min-height: 320px;

  // info React Flow 内部覆盖层
  .react-flow {
    background: transparent;
  }

  // info 控制按钮主题适配
  .react-flow__controls {
    box-shadow: 0 2px 6px color-mix(in srgb, var(--foreground) 10%, transparent);

    &-button {
      background: var(--background-primary);
      border-color: var(--border-color);
      color: var(--text-secondary);

      &:hover {
        background: var(--hover-bg);
        color: var(--text-primary);
      }

      svg {
        fill: currentColor;
      }
    }
  }

  // info MiniMap 主题适配
  .react-flow__minimap {
    background: var(--background-primary);
    border: 1px solid var(--border-color);
    border-radius: 4px;
  }

  // info 边路径选中时不使用默认蓝色
  .react-flow__edge.selected .react-flow__edge-path {
    outline: none;
  }

  // info 节点聚焦轮廓移除
  .react-flow__node {
    &:focus {
      outline: none;
    }
  }
`;

/** 空状态提示 */
export const EmptyHint = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  height: 320px;
  color: var(--text-desc);
  font-size: ${FontSize.Small};
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--background-secondary);
  margin: 8px;
`;
