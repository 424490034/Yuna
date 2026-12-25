// 组件自持作用域主题：承载 .yuna-scope 类名、UI 风格标识与明暗方案
import React, { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import type { AgentChatColorScheme } from '../types/surface';
import { syncYunaPopupHostTheme } from '../utils/yunaPopupContainer';

// yuna 固定的 UI 风格标识，供作用域样式变量选择器命中
const AGENT_CHAT_UI_STYLE = 'mac-codex';

// 宿主根元素上的明暗标识属性
const HOST_COLOR_SCHEME_ATTR = 'data-color-scheme';

// 宿主未声明明暗时的兜底方案
const DEFAULT_COLOR_SCHEME: AgentChatColorScheme = 'light';

// 作用域根容器：补齐 yuna 基础字体/前景色，并撑满父级高度
const ScopeRoot = styled.div`
  display: flex;
  flex-direction: column;
  font-family: var(--void-ui-font-family);
  font-size: 14px;
  line-height: 22px;
  color: var(--void-fg-0);
  -webkit-font-smoothing: antialiased;
  height: 100%;
  min-height: 0;
  overflow: hidden;
`;

// 从宿主根元素读取明暗方案
function readHostColorScheme(): AgentChatColorScheme {
  if (typeof document === 'undefined') {
    return DEFAULT_COLOR_SCHEME;
  }
  const value = document.documentElement.getAttribute(HOST_COLOR_SCHEME_ATTR);
  return value === 'dark' ? 'dark' : DEFAULT_COLOR_SCHEME;
}

// 明暗方案解析：显式 prop 优先，缺省跟随宿主根元素属性变化
export function useAgentChatColorScheme(
  explicit?: AgentChatColorScheme,
): AgentChatColorScheme {
  // 宿主属性读取结果
  const [hostScheme, setHostScheme] = useState<AgentChatColorScheme>(readHostColorScheme);

  // 监听宿主根元素 data-color-scheme 变化，释放时断开观察
  useEffect(() => {
    if (explicit || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return undefined;
    }
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      setHostScheme(readHostColorScheme());
    });
    observer.observe(root, { attributes: true, attributeFilter: [HOST_COLOR_SCHEME_ATTR] });
    return () => observer.disconnect();
  }, [explicit]);

  return explicit ?? hostScheme;
}

// 作用域容器属性
export interface AgentChatScopeProps {
  // 已解析的明暗方案
  colorScheme: AgentChatColorScheme;
  // 面板内容
  children: React.ReactNode;
}

// 作用域根包装：类名 + 固定 UI 风格 + 明暗方案
export const AgentChatScope: React.FC<AgentChatScopeProps> = ({ colorScheme, children }) => {
  // 根属性对象（避免每轮新建对象字面量）
  const attrs = useMemo(
    () => ({
      'data-ui-style': AGENT_CHAT_UI_STYLE,
      'data-color-scheme': colorScheme,
    }),
    [colorScheme],
  );

  // info 同步弹层宿主明暗：挂 #root 的 Modal/抽屉经宿主节点继承 .yuna-scope 作用域样式
  useEffect(() => {
    syncYunaPopupHostTheme(colorScheme);
  }, [colorScheme]);

  return (
    <ScopeRoot className="yuna-scope" {...attrs}>
      {children}
    </ScopeRoot>
  );
};
