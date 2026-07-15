// info MessageNavigation 浮动导航面板样式定义 - styled-components 样式组件
import styled from 'styled-components';

// info 导航容器 - 固定在右侧垂直居中
export const NavigationContainer = styled.div<{ $visible: boolean }>`
  position: fixed;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  z-index: 100;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 8px 4px;
  border-radius: 8px 0 0 8px;
  background: var(--card);
  border: 0.5px solid var(--border-color);
  border-right: none;
  opacity: ${({ $visible }) => ($visible ? 1 : 0)};
  transition: opacity 0.2s ease;
  pointer-events: ${({ $visible }) => ($visible ? 'auto' : 'none')};
`;

// info 导航按钮 - 悬浮显示图标
export const NavButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    background: var(--background-secondary);
    color: var(--primary);
  }

  &:active {
    transform: scale(0.95);
  }
`;

// info 触发区域 - 右侧边缘悬停显示导航面板
export const TriggerArea = styled.div`
  position: fixed;
  right: 0;
  top: 0;
  bottom: 0;
  width: 20px;
  z-index: 99;
`;