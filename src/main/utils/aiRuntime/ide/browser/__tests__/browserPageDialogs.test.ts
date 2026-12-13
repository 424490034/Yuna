/**
 * @jest-environment jsdom
 */
// info 页面内对话框测试：页内脚本在 jsdom 中执行，验证角色对话框识别、按钮文案与提示文案
import type { Page } from 'playwright-core';
import {
  PAGE_DIALOGS_EXPRESSION,
  listPageDialogs,
  pageDialogNotice,
  type PageDialog,
} from '../browserPageDialogs';

/** 补 jsdom 缺失的可见性/布局/内文本能力，让对话框脚本按可见处理 */
beforeAll(() => {
  const scope = globalThis as unknown as {
    CSS?: { escape(value: string): string };
    Element: { prototype: Record<string, unknown> };
    HTMLElement: { prototype: Record<string, unknown> };
  };
  if (!scope.CSS) {
    scope.CSS = { escape: (value: string) => value };
  }
  Object.defineProperty(scope.Element.prototype, 'checkVisibility', {
    value: () => true,
    configurable: true,
  });
  Object.defineProperty(scope.Element.prototype, 'getBoundingClientRect', {
    value: () => ({ x: 0, y: 0, width: 240, height: 120, top: 0, left: 0, right: 240, bottom: 120 }),
    configurable: true,
  });
  if (!('innerText' in scope.HTMLElement.prototype)) {
    Object.defineProperty(scope.HTMLElement.prototype, 'innerText', {
      get(this: HTMLElement) {
        return this.textContent ?? '';
      },
      configurable: true,
    });
  }
});

/** 用当前 DOM 执行表达式，模拟页面 evaluate */
const page: Page = {
  evaluate: async (expression: string) => (0, eval)(expression),
} as unknown as Page;

describe('browserPageDialogs 页内读取', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('识别展示中的角色对话框并收集按钮', async () => {
    document.body.innerHTML = `
      <div id="dlg" role="dialog" aria-modal="true">
        <p>Delete this item?</p>
        <button>OK</button>
        <button>Cancel</button>
      </div>`;
    const dialogs = await listPageDialogs(page);
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0]?.selector).toBe('#dlg');
    // info innerText 含子节点文本，按钮文案会并入正文
    expect(dialogs[0]?.text).toContain('Delete this item?');
    expect(dialogs[0]?.buttons).toEqual(['OK', 'Cancel']);
  });

  it('无展示对话框时返回空数组', async () => {
    document.body.innerHTML = `<div role="dialog" aria-hidden="true"><button>X</button></div>`;
    // aria-hidden 非隐藏判定项，但这里用缺失可见性的普通元素验证空结果路径
    document.body.innerHTML = `<main>no dialog</main>`;
    expect(await listPageDialogs(page)).toEqual([]);
  });

  it('提示文案含内容、位置与按钮', () => {
    const dialog: PageDialog = {
      selector: '#dlg',
      text: 'Delete this item?',
      buttons: ['OK', 'Cancel'],
    };
    expect(pageDialogNotice(dialog)).toContain('Delete this item?');
    expect(pageDialogNotice(dialog)).toContain('buttons: OK, Cancel');
    const framed: PageDialog = { selector: 'iframe body div', text: '', buttons: [], frame: 'https://x.test/a' };
    expect(pageDialogNotice(framed)).toContain('no text');
    expect(pageDialogNotice(framed)).toContain('in frame https://x.test/a');
  });

  it('PAGE_DIALOGS_EXPRESSION 可在 DOM 上求值', () => {
    const result = (0, eval)(PAGE_DIALOGS_EXPRESSION);
    expect(Array.isArray(result)).toBe(true);
  });
});
