/**
 * @jest-environment node
 */
// info 页面脚本构建器测试：只校验生成字符串（参数注入、转义、语法有效），不执行页面脚本

import {
  BROWSER_READ_DEFAULT_MAX_CHARS,
  BROWSER_READ_MAX_CHARS,
  BROWSER_READ_MIN_CHARS,
  BROWSER_WAIT_DEFAULT_TIMEOUT_MS,
  BROWSER_WAIT_MAX_TIMEOUT_MS,
  BROWSER_WAIT_MIN_TIMEOUT_MS,
  buildBrowserClickScript,
  buildBrowserDragScript,
  buildBrowserHoverScript,
  buildBrowserInputScript,
  buildBrowserPressKeyScript,
  buildBrowserReadPageScript,
  buildBrowserScrollScript,
  buildBrowserSelectOptionScript,
  buildBrowserWaitForSelectorScript,
  clampBrowserReadMaxChars,
  clampBrowserWaitTimeout,
  normalizeBrowserExtractedText,
} from '../browserPageOpsScript';

/** 断言脚本文本可被解析为合法 JS 表达式（防止模板拼接破坏语法） */
const expectCompilable = (script: string): void => {
  expect(() => new Function(`return (${script});`)).not.toThrow();
};

/** 含引号、反斜杠与结束标签的恶意选择器（验证注入安全性） */
const NASTY_SELECTOR = 'a"b\'c\\d</script>';

describe('读页文本规范化', () => {
  it('压缩软换行、连续空行与重复空格', () => {
    const raw = 'a  b\r\n\n\n\nc\u00a0d';
    expect(normalizeBrowserExtractedText(raw, 1000)).toBe('a b\n\nc d');
  });

  it('超过上限时截断并追加标记', () => {
    const result = normalizeBrowserExtractedText('x'.repeat(50), 10);
    expect(result.startsWith('x'.repeat(10))).toBe(true);
    expect(result.endsWith('... (truncated)')).toBe(true);
  });

  it('未超上限时原样返回且不带截断标记', () => {
    expect(normalizeBrowserExtractedText('short', 1000)).toBe('short');
  });
});

describe('参数收敛', () => {
  it('maxChars 缺省取默认值', () => {
    expect(clampBrowserReadMaxChars(undefined)).toBe(
      BROWSER_READ_DEFAULT_MAX_CHARS,
    );
  });

  it('maxChars 低于下限与高于上限均被夹紧', () => {
    expect(clampBrowserReadMaxChars(0)).toBe(BROWSER_READ_MIN_CHARS);
    expect(clampBrowserReadMaxChars(Number.MAX_SAFE_INTEGER)).toBe(
      BROWSER_READ_MAX_CHARS,
    );
  });

  it('maxChars 小数向下取整', () => {
    expect(clampBrowserReadMaxChars(1234.9)).toBe(1234);
  });

  it('等待超时按区间夹紧', () => {
    expect(clampBrowserWaitTimeout(undefined)).toBe(
      BROWSER_WAIT_DEFAULT_TIMEOUT_MS,
    );
    expect(clampBrowserWaitTimeout(-1)).toBe(BROWSER_WAIT_MIN_TIMEOUT_MS);
    expect(clampBrowserWaitTimeout(999_999)).toBe(BROWSER_WAIT_MAX_TIMEOUT_MS);
  });
});

describe('读页脚本', () => {
  it('注入选择器与上限，且语法有效', () => {
    const script = buildBrowserReadPageScript({
      selector: NASTY_SELECTOR,
      maxChars: 4321,
    });
    expectCompilable(script);
    expect(script).toContain('"maxChars":4321');
    expect(script).toContain('a\\"b\'c\\\\d</script>');
  });

  it('未指定选择器时读取整页正文', () => {
    const script = buildBrowserReadPageScript({ maxChars: 1000 });
    expectCompilable(script);
    expect(script).toContain('document.querySelector(args.selector)');
    expect(script).toContain("document.body || document.documentElement");
  });

  it('includeHtml 开关进入参数', () => {
    expect(
      buildBrowserReadPageScript({ maxChars: 1000, includeHtml: true }),
    ).toContain('"includeHtml":true');
    expect(
      buildBrowserReadPageScript({ maxChars: 1000, includeHtml: false }),
    ).toContain('"includeHtml":false');
  });
});

describe('交互脚本', () => {
  it('点击脚本含滚动到视口与前后状态回传', () => {
    const script = buildBrowserClickScript({ selector: NASTY_SELECTOR });
    expectCompilable(script);
    expect(script).toContain('scrollIntoView');
    expect(script).toContain('urlBefore');
    expect(script).toContain('urlAfter');
  });

  it('填值脚本含原生 setter 与回车提交分支', () => {
    const script = buildBrowserInputScript({
      selector: '#q',
      text: 'he said "hi" \\ bye',
      pressEnter: true,
    });
    expectCompilable(script);
    expect(script).toContain('setNativeValue');
    expect(script).toContain('"pressEnter":true');
    expect(script).toContain('he said \\"hi\\" \\\\ bye');
  });

  it('等待脚本携带 visible 与超时', () => {
    const script = buildBrowserWaitForSelectorScript({
      selector: '#list',
      visible: true,
      timeoutMs: 3000,
    });
    expectCompilable(script);
    expect(script).toContain('"visible":true');
    expect(script).toContain('"timeoutMs":3000');
    expect(script).toContain('MutationObserver');
  });

  it('悬停脚本派发 mouseover/mouseenter/mousemove', () => {
    const script = buildBrowserHoverScript({ selector: NASTY_SELECTOR });
    expectCompilable(script);
    expect(script).toContain("'mouseover'");
    expect(script).toContain("'mouseenter'");
    expect(script).toContain("'mousemove'");
  });

  it('滚动脚本支持增量与元素对齐两种模式', () => {
    const deltaScript = buildBrowserScrollScript({ deltaY: 320, deltaX: 8 });
    expectCompilable(deltaScript);
    expect(deltaScript).toContain('"deltaY":320');
    expect(deltaScript).toContain('"deltaX":8');

    const alignScript = buildBrowserScrollScript({
      alignToSelector: NASTY_SELECTOR,
    });
    expectCompilable(alignScript);
    expect(alignScript).toContain("mode: 'align'");
  });

  it('下拉选择脚本按 value/label/文本匹配', () => {
    const script = buildBrowserSelectOptionScript({
      selector: 'select#s',
      value: 'B"2',
    });
    expectCompilable(script);
    expect(script).toContain('HTMLSelectElement');
    expect(script).toContain('B\\"2');
  });

  it('按键脚本携带修饰符', () => {
    const script = buildBrowserPressKeyScript({
      key: 'a',
      modifiers: ['Control', 'Shift'],
    });
    expectCompilable(script);
    expect(script).toContain('"key":"a"');
    expect(script).toContain('"modifiers":["Control","Shift"]');
    expect(script).toContain("includes('Control')");
  });

  it('拖拽脚本支持目标选择器与坐标两种落点', () => {
    const script = buildBrowserDragScript({
      selector: NASTY_SELECTOR,
      targetSelector: '#drop',
    });
    expectCompilable(script);
    expect(script).toContain('dragstart');
    expect(script).toContain('drop');
    expect(script).toContain('"toX":0');
  });
});
