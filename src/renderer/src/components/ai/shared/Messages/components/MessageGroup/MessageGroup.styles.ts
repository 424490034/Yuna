// info MessageGroup 样式 — 四种布局的容器样式

import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';

/** 多模型组外层容器 */
export const GroupContainer = styled.div<{ $layout: string }>`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 8px;
`;

/** 模型选择器工具栏 */
export const ModelToolbar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 0;
  flex-shrink: 0;
`;

/** 模型选择按钮组 */
export const ModelButtonGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
`;

/** 单个模型按钮 */
export const ModelButton = styled.button<{ $active: boolean }>`
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 6px;
  border: 0.5px solid ${({ $active }) => ($active ? 'var(--primary)' : 'var(--border-color)')};
  background: ${({ $active }) => ($active ? 'var(--primary-light)' : 'transparent')};
  color: ${({ $active }) => ($active ? 'var(--primary)' : 'var(--text-secondary)')};
  font-size: ${FontSize.Small};
  cursor: pointer;
  transition: all 0.2s ease;
  white-space: nowrap;

  &:hover {
    border-color: var(--primary);
    color: var(--primary);
    background: var(--primary-light);
  }
`;

/** 设置按钮 */
export const SettingsButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: 0.5px solid var(--border-color);
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.2s ease;
  flex-shrink: 0;

  &:hover {
    border-color: var(--primary);
    color: var(--primary);
    background: var(--primary-light);
  }
`;

/** 消息内容区域 — 根据布局选择不同布局方式 */
export const MessagesContainer = styled.div<{ $layout: string; $gridColumns: number }>`
  display: ${({ $layout }) => ($layout === 'fold' ? 'block' : 'flex')};
  flex-direction: ${({ $layout }) => ($layout === 'vertical' ? 'column' : 'row')};
  gap: 8px;

  ${({ $layout, $gridColumns }) =>
    $layout === 'grid' &&
    `
    display: grid;
    grid-template-columns: repeat(${$gridColumns}, 1fr);
  `}

  ${({ $layout }) =>
    $layout === 'horizontal' &&
    `
    & > * {
      flex: 1;
      min-width: 0;
    }
  `}
`;

/** 折叠模式下的隐藏消息标记（非选中消息不渲染） */
export const HiddenMessage = styled.div`
  display: none;
`;

/** 设置弹窗内容 */
export const SettingsContent = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 8px;
  min-width: 200px;
`;

/** 设置项行 */
export const SettingRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

/** 设置项标签 */
export const SettingLabel = styled.span`
  font-size: ${FontSize.Small};
  color: var(--text-secondary);
  font-weight: 500;
`;

/** 布局选项行 */
export const LayoutOptions = styled.div`
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
`;

/** 布局选项按钮 */
export const LayoutOption = styled.button<{ $active: boolean }>`
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 6px;
  border: 0.5px solid ${({ $active }) => ($active ? 'var(--primary)' : 'var(--border-color)')};
  background: ${({ $active }) => ($active ? 'var(--primary-light)' : 'transparent')};
  color: ${({ $active }) => ($active ? 'var(--primary)' : 'var(--text-secondary)')};
  font-size: ${FontSize.Small};
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover {
    border-color: var(--primary);
    color: var(--primary);
  }
`;