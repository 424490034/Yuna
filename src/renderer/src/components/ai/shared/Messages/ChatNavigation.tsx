// info 对话导航组件 — 用于在消息列表顶部快速加载更早的历史消息
import React, { useCallback } from 'react';
import styled, { keyframes } from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info 对话导航 Props
interface ChatNavigationProps {
  // info 是否有更旧的消息可加载
  hasOlder: boolean;
  // info 是否正在加载
  isLoading: boolean;
  // info 加载更旧消息的回调
  onLoadOlder: () => void;
}

// info 旋转动画关键帧
const spin = keyframes`
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
`;

// info 导航容器 — 水平居中排布
const NavigationContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 16px;
`;

// info 加载按钮 — 参考 cherry-studio ghost button 样式
const LoadButton = styled.button`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 16px;
  border: 0.5px solid var(--border-color);
  border-radius: 16px;
  background: var(--card);
  color: var(--text-secondary);
  font-size: ${FontSize.Small};
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;

  &:hover {
    background: var(--background-secondary);
    color: var(--text-primary);
  }
`;

// info 旋转加载图标
const SpinnerIcon = styled.span`
  display: inline-block;
  width: 14px;
  height: 14px;
  border: 2px solid var(--border-color);
  border-top-color: var(--primary);
  border-radius: 50%;
  animation: ${spin} 0.8s linear infinite;
`;

// info 已到最早消息的提示文本
const EndText = styled.span`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Regular};
  color: var(--text-desc);
`;

// info ChatNavigation 组件 — 顶部导航，支持"加载更多"和"已到最早"两种状态
const ChatNavigation: React.FC<ChatNavigationProps> = ({
  hasOlder,
  isLoading,
  onLoadOlder,
}) => {
  // info 点击加载更多（useCallback 稳定引用）
  const handleLoadOlder = useCallback(() => {
    if (!isLoading && onLoadOlder) {
      onLoadOlder();
    }
  }, [isLoading, onLoadOlder]);

  // info 加载中 → 显示加载指示器
  if (isLoading) {
    return (
      <NavigationContainer>
        <SpinnerIcon />
      </NavigationContainer>
    );
  }

  // info 有更多消息 → 显示加载按钮
  if (hasOlder) {
    return (
      <NavigationContainer>
        <LoadButton onClick={handleLoadOlder}>
          <span>加载更多消息</span>
        </LoadButton>
      </NavigationContainer>
    );
  }

  // info 已无更多消息 → 显示提示
  return (
    <NavigationContainer>
      <EndText>- 已到最早消息 -</EndText>
    </NavigationContainer>
  );
};

export default ChatNavigation;