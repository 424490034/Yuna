// 作用域主题测试：宿主明暗读取/跟随、显式覆盖与作用域根属性
import React from 'react';
import { act, render, renderHook } from '@testing-library/react';
import { AgentChatScope, useAgentChatColorScheme } from '../AgentChatScope';

describe('useAgentChatColorScheme', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-color-scheme');
  });

  it('显式 prop 优先于宿主属性', () => {
    document.documentElement.setAttribute('data-color-scheme', 'light');
    const { result } = renderHook(() => useAgentChatColorScheme('dark'));
    expect(result.current).toBe('dark');
  });

  it('缺省读取宿主根元素 data-color-scheme', () => {
    document.documentElement.setAttribute('data-color-scheme', 'dark');
    const { result } = renderHook(() => useAgentChatColorScheme());
    expect(result.current).toBe('dark');
  });

  it('宿主未声明明暗时回落 light，非法值同样回落 light', () => {
    document.documentElement.setAttribute('data-color-scheme', 'sepia');
    const { result } = renderHook(() => useAgentChatColorScheme());
    expect(result.current).toBe('light');
  });

  it('跟随宿主 data-color-scheme 变化', async () => {
    document.documentElement.setAttribute('data-color-scheme', 'light');
    const { result } = renderHook(() => useAgentChatColorScheme());
    expect(result.current).toBe('light');

    await act(async () => {
      document.documentElement.setAttribute('data-color-scheme', 'dark');
    });
    expect(result.current).toBe('dark');
  });
});

describe('AgentChatScope', () => {
  it('承载作用域类名、固定 UI 风格与明暗方案', () => {
    const { container } = render(
      <AgentChatScope colorScheme="dark">
        <div>内容</div>
      </AgentChatScope>,
    );
    const root = container.firstChild as HTMLElement;
    expect(root).toHaveClass('yuna-scope');
    expect(root).toHaveAttribute('data-ui-style', 'mac-codex');
    expect(root).toHaveAttribute('data-color-scheme', 'dark');
  });

  it('渲染子内容', () => {
    const { getByText } = render(
      <AgentChatScope colorScheme="light">
        <span>面板内容</span>
      </AgentChatScope>,
    );
    expect(getByText('面板内容')).toBeTruthy();
  });
});
