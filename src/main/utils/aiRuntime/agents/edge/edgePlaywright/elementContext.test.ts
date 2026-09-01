// info elementContext 单测：refToSelector / buildHtmlPath / formatElementContext 纯函数覆盖，
// info 验证 aria-ref 转 selector、DOM 路径拼接与面向模型的元素描述输出。

import { refToSelector, buildHtmlPath, formatElementContext } from './elementContext';
import type { EdgeElementContext } from './types';

describe('refToSelector', () => {
  test('把 aria-ref 展开为 Playwright aria-ref 引擎选择器', () => {
    expect(refToSelector('abc-123')).toBe('aria-ref=abc-123');
  });

  test('ref 原样透传（引擎语法不做属性转义）', () => {
    expect(refToSelector('e36')).toBe('aria-ref=e36');
  });
});

describe('buildHtmlPath', () => {
  test('拼接 tag#id.class 路径', () => {
    const ancestors = [
      { tagName: 'DIV', classNames: ['container'] },
      { tagName: 'BUTTON', id: 'submit', classNames: ['primary', 'large'] },
    ];
    expect(buildHtmlPath(ancestors)).toBe('DIV.container>BUTTON#submit.primary.large');
  });

  test('无 id/class 时仅输出 tagName', () => {
    expect(buildHtmlPath([{ tagName: 'SPAN' }])).toBe('SPAN');
  });
});

describe('formatElementContext', () => {
  const element: EdgeElementContext = {
    ref: 'aria-1',
    htmlPath: 'DIV#app>BUTTON.go',
    outerHTML: '<button class="go">Go</button>',
    css: 'color: #fff;',
    bounds: { x: 10, y: 20, width: 100, height: 30 },
    attributes: { 'aria-ref': 'aria-1' },
    hidden: false,
  };

  test('输出含 ref / htmlPath / 位置信息', () => {
    const text = formatElementContext(element);
    expect(text).toContain('引用 (ref)：aria-1');
    expect(text).toContain('HTML 路径：DIV#app>BUTTON.go');
    expect(text).toContain('位置：x=10, y=20');
    expect(text).toContain('宽=100, 高=30');
  });

  test('包含外 HTML 与压缩样式', () => {
    const text = formatElementContext(element);
    expect(text).toContain('外 HTML：<button class="go">Go</button>');
    expect(text).toContain('样式：color: #fff;');
  });

  test('hidden 元素标注可见性', () => {
    const text = formatElementContext({ ...element, hidden: true });
    expect(text).toContain('可见性：隐藏 (hidden)');
  });

  test('过长外 HTML 截断超过 maxOuterHTML', () => {
    const long = { ...element, outerHTML: 'x'.repeat(3000) };
    const text = formatElementContext(long, 100);
    expect(text).not.toContain('x'.repeat(3000));
    expect(text).toContain('(截断)');
  });

  test('过长压缩样式截断超过 maxCss', () => {
    const longCss = { ...element, css: 'y'.repeat(5000) };
    const text = formatElementContext(longCss, 1200, 200);
    expect(text).not.toContain('y'.repeat(5000));
    expect(text).toContain('(截断)');
    expect(text).toContain('样式：yyy');
  });

  test('bounds 为小数时四舍五入为整数', () => {
    const text = formatElementContext({
      ...element,
      bounds: { x: 10.6, y: 20.4, width: 100.9, height: 30.1 },
    });
    expect(text).toContain('x=11, y=20, 宽=101, 高=30');
  });
});