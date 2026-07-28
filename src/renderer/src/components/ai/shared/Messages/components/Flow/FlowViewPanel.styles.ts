// info FlowViewPanel 样式定义 — 消息流图浮层面板
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

/** 流图面板根容器 */
export const PanelRoot = styled.div<{ $visible: boolean }>`
  position: absolute;
  right: 12px;
  bottom: 12px;
  width: 480px;
  height: 360px;
  background: var(--background-primary);
  border: 1px solid var(--border-color);
  border-radius: 10px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.12);
  display: ${({ $visible }) => ($visible ? 'flex' : 'none')};
  flex-direction: column;
  z-index: 100;
  overflow: hidden;
`;

/** 面板头部 */
export const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-color);
  flex-shrink: 0;
`;

/** 面板标题 */
export const PanelTitle = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
`;

/** 头部操作区 */
export const HeaderActions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;

/** 头部按钮 */
export const HeaderButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  border-radius: 4px;
  font-size: 14px;

  &:hover {
    background: var(--hover-bg);
    color: var(--text-primary);
  }
`;

/** 面板内容区（SVG 画布滚动容器） */
export const PanelBody = styled.div`
  flex: 1;
  overflow: auto;
  min-height: 0;
`;

/** 切换按钮 — 浮动在消息列表右下角 */
export const ToggleButton = styled.button<{ $active: boolean }>`
  position: absolute;
  right: 12px;
  bottom: 12px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid ${({ $active }) => ($active ? 'var(--primary)' : 'var(--border-color)')};
  background: ${({ $active }) => ($active ? 'var(--primary)' : 'var(--background-primary)')};
  color: ${({ $active }) => ($active ? '#fff' : 'var(--text-secondary)')};
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  z-index: 99;
  transition: all 0.2s ease;

  &:hover {
    border-color: var(--primary);
    color: ${({ $active }) => ($active ? '#fff' : 'var(--primary)')};
  }
`;