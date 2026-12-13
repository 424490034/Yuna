/**
 * @jest-environment node
 */
// info Playwright 新动作接线测试：form / form_fill / page_dialogs / menu_path / menu_click
// info 页面 evaluate 按表达式标记返回真实结构，locator 记录点击/悬停，验证参数翻译与结果包装

const ensureMock = jest.fn();
jest.mock('../browserEnsure', () => ({
  ensureYunaBrowserWindowReady: (hostKey: string, opts?: unknown) => ensureMock(hostKey, opts),
  normalizeBrowserSeedUrl: (raw: string) => raw,
}));

const acquireMock = jest.fn();
const statusMock = jest.fn(async () => ({ enabled: true, connected: false, port: null }));
jest.mock('../playwrightBridge', () => ({
  acquirePageForHost: (ref: unknown, opts?: unknown) => acquireMock(ref, opts),
  getPlaywrightStatus: () => statusMock(),
}));

import { EventEmitter } from 'node:events';
import type { Page } from 'playwright-core';
import { executePlaywrightTool, PLAYWRIGHT_TOOL_ACTIONS } from '../playwrightTool';

/** 空表单摘要（含 email 字段供 form_fill 按名解析） */
const FORM_SUMMARY = {
  selector: '#signup',
  action: 'https://example.com/register',
  method: 'post',
  fields: [
    { selector: '#email', name: 'email', type: 'text', label: 'Email', value: '', required: true },
  ],
  hidden: [],
  submit: [{ selector: '#go', text: 'Go' }],
};

/** 隐藏菜单项（menu_path 结果） */
const MENU_SCAN = {
  path: [],
  items: [
    {
      tag: 'h1',
      role: 'menuitem',
      label: 'Open',
      path: ['File'],
      reveal: [{ tag: 't1', label: 'File', click: true }],
    },
  ],
};

/** 构造假页面：evaluate 按表达式标记返回结构，locator 记录动作 */
function makePage(): Page {
  const emitter = new EventEmitter();
  const clicks: string[] = [];
  const page: Record<string, unknown> = {
    on: (event: string, handler: (...args: unknown[]) => void) => {
      emitter.on(event, handler);
      return page;
    },
    once: (event: string, handler: (...args: unknown[]) => void) => {
      emitter.once(event, handler);
      return page;
    },
    off: (event: string, handler: (...args: unknown[]) => void) => {
      emitter.off(event, handler);
      return page;
    },
    url: () => 'https://example.com/',
    title: async () => 'Example',
    waitForTimeout: async () => undefined,
    evaluate: async (expression: string) => {
      if (expression.includes('NOT_TEXT')) return [FORM_SUMMARY];
      if (expression.includes('pageDialogCounter')) return [{ selector: '#dlg', text: 'Delete?', buttons: ['OK'] }];
      if (expression.includes('data-yuna-act')) return MENU_SCAN;
      if (expression.includes('option-not-found')) return [{ selector: '#email', ok: true }];
      if (expression.includes('no-form')) return { ok: true, action: '/register', method: 'post' };
      return undefined;
    },
    locator: (selector: string) => ({
      click: async () => {
        clicks.push(`click:${selector}`);
      },
      hover: async () => {
        clicks.push(`hover:${selector}`);
      },
    }),
  };
  (page as { clicks?: string[] }).clicks = clicks;
  return page as unknown as Page;
}

/** 默认执行上下文 */
const ctx = { hostKey: 'host-1', workspaceRoot: null };

/** 执行一次工具调用 */
const run = (args: Record<string, unknown>) =>
  executePlaywrightTool({ id: 't', name: 'playwright', arguments: args }, ctx);

describe('playwright 新动作接线', () => {
  let page: Page;
  beforeEach(() => {
    ensureMock.mockReset();
    acquireMock.mockReset();
    statusMock.mockClear();
    page = makePage();
    ensureMock.mockResolvedValue({ ok: true, opened: false });
    acquireMock.mockResolvedValue({ page, context: {}, webContentsId: 1 });
  });

  it('动作枚举包含表单/弹窗/菜单新动作', () => {
    expect(PLAYWRIGHT_TOOL_ACTIONS).toEqual(
      expect.arrayContaining(['form', 'form_fill', 'page_dialogs', 'menu_path', 'menu_click']),
    );
  });

  it('form 读取表单结构', async () => {
    const result = await run({ action: 'form', selector: '#signup' });
    expect(result.isError).toBe(false);
    expect(result.content).toContain('#signup');
    expect(result.content).toContain('Email');
  });

  it('form_fill 按字段名填充并在 submit 时提交', async () => {
    const result = await run({ action: 'form_fill', selector: '#signup', fields: { email: 'a@b.com' }, submit: true });
    expect(result.isError).toBe(false);
    const payload = JSON.parse(result.content) as { ok: boolean; filled: unknown[]; submit: { ok: boolean } };
    expect(payload.ok).toBe(true);
    expect(payload.filled).toHaveLength(1);
    expect(payload.submit.ok).toBe(true);
  });

  it('form_fill 缺少可用字段时报错', async () => {
    const result = await run({ action: 'form_fill', selector: '#signup', fields: { unknown: 'x' } });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('fields is required');
  });

  it('page_dialogs 列出页面内对话框与提示', async () => {
    const result = await run({ action: 'page_dialogs' });
    const payload = JSON.parse(result.content) as { total: number; notices: string[] };
    expect(payload.total).toBe(1);
    expect(payload.notices[0]).toContain('Delete?');
  });

  it('menu_path 返回隐藏菜单项', async () => {
    const result = await run({ action: 'menu_path' });
    const payload = JSON.parse(result.content) as { items: typeof MENU_SCAN.items };
    expect(payload.items.map((item) => item.label)).toEqual(['Open']);
  });

  it('menu_click 先展开再点击目标项', async () => {
    const result = await run({ action: 'menu_click', tag: 'h1' });
    expect(result.isError).toBe(false);
    const payload = JSON.parse(result.content) as { clicked: { label: string } };
    expect(payload.clicked.label).toBe('Open');
    const clicks = (page as unknown as { clicks: string[] }).clicks;
    expect(clicks).toEqual([
      'click:[data-yuna-act="t1"]',
      'click:[data-yuna-act="h1"]',
    ]);
  });

  it('menu_click 未命中时报错', async () => {
    const result = await run({ action: 'menu_click', tag: 'h9' });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('not found');
  });
});
