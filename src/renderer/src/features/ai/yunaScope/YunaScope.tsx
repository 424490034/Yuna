import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Theme } from '../../../consts/theme';
import type { YunaScopeProps } from './types';

// yuna 固定的 UI 风格标识，供作用域样式变量选择器命中
const YUNA_UI_STYLE = 'mac-codex';

// 主应用主题到作用域配色的完整映射，不静默兜底
const COLOR_SCHEME_BY_THEME: Record<Theme, 'light' | 'dark'> = {
  [Theme.Dark]: 'dark',
  [Theme.White]: 'light',
};

// 作用域根容器：承载类名与 data 属性，并补齐 yuna 基础字体/前景色（与 IDE 窗口一致）
// fullHeight：父级为 block 时子级 height:100% 需要显式高度声明，否则按内容撑开导致不满高
const ScopeRoot = styled.div<{ $fullHeight?: boolean }>`
  font-family: var(--void-ui-font-family);
  font-size: 14px;
  line-height: 22px;
  color: var(--void-fg-0);
  -webkit-font-smoothing: antialiased;

  ${({ $fullHeight }) =>
    $fullHeight
      ? `
  height: 100%;
  min-height: 0;
  overflow: hidden;
`
      : ''}
`;

// yuna 面板根包装：作用域类名 + 固定 UI 风格 + 主应用主题映射的配色
export const YunaScope: React.FC<YunaScopeProps> = ({ theme, children, fullHeight }) => {
  // 将主应用主题映射为作用域配色标识
  const colorScheme = useMemo(() => COLOR_SCHEME_BY_THEME[theme], [theme]);

  return (
    <ScopeRoot
      className="yuna-scope"
      data-ui-style={YUNA_UI_STYLE}
      data-color-scheme={colorScheme}
      $fullHeight={fullHeight}
    >
      {children}
    </ScopeRoot>
  );
};
