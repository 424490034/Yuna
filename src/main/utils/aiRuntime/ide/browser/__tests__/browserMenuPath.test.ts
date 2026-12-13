/**
 * @jest-environment jsdom
 */
// info 菜单路径测试：页内扫描函数在 jsdom 中真实执行，验证层级路径、隐藏项与展开器标签
import type { Page } from 'playwright-core';
import {
  MENU_TAG_ATTRIBUTE,
  pageMenuScan,
  pickMenuItem,
  scanMenuPath,
  type MenuScan,
} from '../browserMenuPath';

/** 补 jsdom 缺失的 CSS.escape */
beforeAll(() => {
  const scope = globalThis as unknown as { CSS?: { escape(value: string): string } };
  if (!scope.CSS) {
    scope.CSS = { escape: (value: string) => value };
  }
});

/** 构造一个关闭的二级菜单：按钮展开后露出隐藏菜单项 */
function mountMenu(): void {
  document.body.innerHTML = `
    <nav aria-label="Main">
      <button id="file-menu" aria-haspopup="menu" aria-expanded="false">File</button>
      <ul role="menu" aria-hidden="true">
        <li role="menuitem">Open</li>
        <li role="menuitem">Save</li>
      </ul>
    </nav>`;
}

/** 用当前 DOM 执行表达式，模拟页面 evaluate */
const page: Page = {
  evaluate: async (expression: string) => (0, eval)(expression),
} as unknown as Page;

describe('browserMenuPath 页内扫描', () => {
  beforeEach(mountMenu);

  it('无 target 时列出隐藏菜单项及其展开器', () => {
    const scan = pageMenuScan(null, 200, MENU_TAG_ATTRIBUTE) as MenuScan;
    expect(scan.items.map((item) => item.label)).toEqual(['Open', 'Save']);
    const first = scan.items[0]!;
    expect(first.path).toEqual(['Main', 'File']);
    expect(first.reveal).toHaveLength(1);
    expect(first.reveal[0]).toMatchObject({ tag: 't1', label: 'File', click: true });
    expect(document.querySelector(`[${MENU_TAG_ATTRIBUTE}="${first.tag}"]`)?.textContent).toBe('Open');
  });

  it('有 target 时返回元素层级路径', () => {
    const item = document.querySelector('li[role="menuitem"]')!;
    const scan = pageMenuScan(item, 200, MENU_TAG_ATTRIBUTE) as MenuScan;
    expect(scan.path).toEqual(['Main', 'File']);
    expect(scan.items).toEqual([]);
  });

  it('重复扫描会先清除上一次的标记', () => {
    pageMenuScan(null, 200, MENU_TAG_ATTRIBUTE);
    expect(document.querySelectorAll(`[${MENU_TAG_ATTRIBUTE}]`).length).toBeGreaterThan(0);
    pageMenuScan(null, 200, MENU_TAG_ATTRIBUTE);
    // 只保留本轮标记：2 个隐藏项 + 1 个展开器
    expect(document.querySelectorAll(`[${MENU_TAG_ATTRIBUTE}]`).length).toBe(3);
  });

  it('scanMenuPath 通过页面 evaluate 序列化执行并返回结果', async () => {
    const scan = await scanMenuPath(page);
    expect(scan.items.map((item) => item.label)).toEqual(['Open', 'Save']);
    const pathScan = await scanMenuPath(page, { selector: 'li[role="menuitem"]' });
    expect(pathScan.path).toEqual(['Main', 'File']);
  });

  it('pickMenuItem 支持按 tag 与层级路径选择', () => {
    const scan = pageMenuScan(null, 200, MENU_TAG_ATTRIBUTE) as MenuScan;
    expect(pickMenuItem(scan.items, { tag: 'h2' })?.label).toBe('Save');
    expect(pickMenuItem(scan.items, { path: ['Main', 'File'] })?.label).toBe('Open');
    expect(pickMenuItem(scan.items, { path: ['未知'] })).toBeUndefined();
    expect(pickMenuItem(scan.items, {})).toBeUndefined();
  });
});
