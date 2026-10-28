// info 抽屉壳主题测试：壳底色/分隔线由 Theme 派生，浅色面板不再叠暗色壳
import React from 'react';
import { render } from '@testing-library/react';
import { ResizableAiDrawer } from '../../../../../../components/ai/shared/ResizableAiDrawer';
import { Theme } from '../../../../../../consts/theme';
import { Color } from '../../../../../../styles/Color';
import { resolveAiShellPalette } from '../../../../../../styles/aiShellTheme';

// info 汇总 styled-components 注入的样式文本（jsdom 通过 CSSOM 插入规则）
function collectInjectedCss(): string {
  return Array.from(document.querySelectorAll('style'))
    .map((style) => {
      // info 样式表实例（jsdom 插入规则时 textContent 为空）
      const sheet = style.sheet as CSSStyleSheet | null;
      if (!sheet) {
        return style.textContent ?? '';
      }
      return Array.from(sheet.cssRules)
        .map((rule) => rule.cssText)
        .join('\n');
    })
    .join('\n');
}

// info 渲染抽屉壳并取根容器
function renderShell(theme: Theme): HTMLElement {
  const { container } = render(
    <ResizableAiDrawer
      storageKey={`shell-theme-${theme}`}
      visible
      featureLabel="ShellThemeTest"
      theme={theme}
    >
      <span>内容</span>
    </ResizableAiDrawer>,
  );
  const root = container.firstElementChild;
  if (!(root instanceof HTMLElement)) {
    throw new Error('抽屉壳根容器缺失');
  }
  return root;
}

describe('抽屉壳配色', () => {
  it('浅色主题取亮色壳底色，深色主题取暗色壳底色', () => {
    // info 浅色壳配色
    const lightPalette = resolveAiShellPalette(Theme.White);
    // info 深色壳配色
    const darkPalette = resolveAiShellPalette(Theme.Dark);

    expect(lightPalette.background).toBe(Color.BackgroundSecondary);
    expect(lightPalette.border).toBe(Color.BorderColor);
    expect(darkPalette.background).toBe(Color.EdgePanelBackground);
    expect(darkPalette.border).toBe(Color.EdgeWhiteAlpha08);
    expect(lightPalette.background).not.toBe(darkPalette.background);
  });

  it('主题切换时根容器样式跟随', () => {
    // info 浅色壳根容器
    const lightRoot = renderShell(Theme.White);
    expect(lightRoot).toHaveAttribute('data-shell-theme', Theme.White);
    // info 深色壳根容器
    const darkRoot = renderShell(Theme.Dark);
    expect(darkRoot).toHaveAttribute('data-shell-theme', Theme.Dark);
    // info 两套主题生成不同壳类名（样式随主题变化）
    expect(lightRoot.className).not.toBe(darkRoot.className);

    // info 壳样式同时包含浅色与深色底色变量
    const css = collectInjectedCss();
    expect(css).toMatch(/background-color:\s*var\(--background-secondary\)/);
    expect(css).toMatch(/background-color:\s*var\(--edge-panel-background\)/);
  });
});
