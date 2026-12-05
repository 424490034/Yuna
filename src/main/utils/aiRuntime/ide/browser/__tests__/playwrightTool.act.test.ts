/**
 * @jest-environment node
 */
// info Playwright act 动作测试：真实动作后按 expect 校验页面 DOM/URL，
// info 覆盖成功/失败、未知 expect、缺目标、超时与动作失败不误报成功

const ensureMock = jest.fn();
jest.mock('../browserEnsure', () => ({
  ensureYunaBrowserWindowReady: (hostKey: string, opts?: unknown) => ensureMock(hostKey, opts),
  normalizeBrowserSeedUrl: (raw: string) => raw,
}));

const acquireMock = jest.fn();
const statusMock = jest.fn(async () => ({ enabled: true, connected: true, port: 9222 }));
jest.mock('../playwrightBridge', () => ({
  acquirePageForHost: (ref: unknown, opts?: unknown) => acquireMock(ref, opts),
  getPlaywrightStatus: () => statusMock(),
}));

import { executePlaywrightTool, PLAYWRIGHT_TOOL_ACTIONS } from '../playwrightTool';

/** 工具上下文 */
const ctx = { hostKey: 'host-act', workspaceRoot: null };

/** 元素状态（供可控定位器返回） */
interface LocatorState {
  /** 文本内容 */
  text?: string;
  /** 输入值 */
  value?: string;
  /** 匹配数量 */
  count?: number;
  /** 是否可见 */
  visible?: boolean;
}

/** 构造可控定位器替身 */
function makeLocator(state: LocatorState): Record<string, unknown> {
  const locator: Record<string, unknown> = {
    count: async () => state.count ?? 1,
    first: () => locator,
    textContent: async () => state.text ?? '',
    inputValue: async () => state.value ?? '',
    isVisible: async () => state.visible ?? true,
    waitFor: async () => undefined,
    scrollIntoViewIfNeeded: async () => undefined,
    boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
    hover: async () => undefined,
    click: async () => undefined,
    fill: async () => undefined,
  };
  return locator;
}

/** 构造可控 Playwright Page 替身 */
function makeActPage(state: LocatorState): { page: never; getUrl: () => string } {
  let currentUrl = 'https://example.com/start';
  const locator = makeLocator(state);
  const page: Record<string, unknown> = {
    url: () => currentUrl,
    title: async () => 'Act Page',
    goto: async (url: string) => {
      currentUrl = url;
      return { status: () => 200 };
    },
    reload: async () => ({ status: () => 200 }),
    evaluate: async () => true,
    waitForTimeout: async () => undefined,
    mouse: {
      move: async () => undefined,
      down: async () => undefined,
      up: async () => undefined,
      wheel: async () => undefined,
    },
    context: () => ({
      newCDPSession: async () => ({
        send: async () => ({ nodes: [] }),
        detach: async () => undefined,
      }),
    }),
    getByText: () => locator,
    getByRole: () => locator,
    getByLabel: () => locator,
    getByPlaceholder: () => locator,
    getByTestId: () => locator,
    locator: () => locator,
    on: () => page,
    once: () => page,
    off: () => page,
  };
  return { page: page as never, getUrl: () => currentUrl };
}

/** 调用 act 动作并返回执行结果 */
function runAct(
  state: LocatorState,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; content: string }> {
  acquireMock.mockResolvedValue({ page: makeActPage(state).page, context: {}, webContentsId: 1 });
  return executePlaywrightTool({ id: 'act', name: 'playwright', arguments: args }, ctx);
}

describe('playwright act 动作', () => {
  beforeEach(() => {
    ensureMock.mockReset();
    acquireMock.mockReset();
    statusMock.mockClear();
    ensureMock.mockResolvedValue({ ok: true, opened: false });
  });

  it('act 已加入动作枚举', () => {
    expect(PLAYWRIGHT_TOOL_ACTIONS).toContain('act');
  });

  it('navigate 后 url_matches 成功', async () => {
    const result = await runAct({}, {
      action: 'act',
      act_action: 'navigate',
      url: 'https://example.com/done',
      expect: 'url_matches',
      expected_text: '/done$',
    });
    expect(result.isError).toBe(false);
    const payload = JSON.parse(result.content) as Record<string, unknown>;
    expect(payload.action).toBe('navigate');
    expect(payload.expect).toBe('url_matches');
    expect(payload.url).toBe('https://example.com/done');
  });

  it('navigate 后 has_text 成功', async () => {
    const result = await runAct({ text: '欢迎回来' }, {
      action: 'act',
      act_action: 'navigate',
      url: 'https://example.com/home',
      text: '欢迎',
      expect: 'has_text',
      expected_text: '欢迎回来',
    });
    expect(result.isError).toBe(false);
  });

  it('navigate 后 has_value 成功', async () => {
    const result = await runAct({ value: 'typed-value' }, {
      action: 'act',
      act_action: 'navigate',
      url: 'https://example.com/form',
      selector: '#name',
      expect: 'has_value',
      expected_text: 'typed-value',
    });
    expect(result.isError).toBe(false);
  });

  it('navigate 后 has_count 成功', async () => {
    const result = await runAct({ count: 3 }, {
      action: 'act',
      act_action: 'navigate',
      url: 'https://example.com/list',
      selector: 'li',
      expect: 'has_count',
      expected_count: 3,
    });
    expect(result.isError).toBe(false);
  });

  it('期望不满足时在超时后返回失败原因', async () => {
    const result = await runAct({ text: '另一个标题' }, {
      action: 'act',
      act_action: 'navigate',
      url: 'https://example.com/home',
      text: '标题',
      expect: 'has_text',
      expected_text: '绝不出现的内容',
      expect_timeout_ms: 40,
      poll_ms: 5,
    });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('act expect has_text failed');
    expect(result.content).toContain('timed out after 40ms');
  });

  it('未知 expect 明确报错且不执行动作', async () => {
    const fake = makeActPage({});
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });
    const result = await executePlaywrightTool(
      {
        id: 'act',
        name: 'playwright',
        arguments: {
          action: 'act',
          act_action: 'navigate',
          url: 'https://example.com/done',
          expect: 'bogus',
        },
      },
      ctx,
    );
    expect(result.isError).toBe(true);
    expect(result.content).toContain('unknown expect "bogus"');
    expect(fake.getUrl()).toBe('https://example.com/start');
  });

  it('缺少元素定位目标准确报错', async () => {
    const result = await runAct({}, {
      action: 'act',
      act_action: 'navigate',
      url: 'https://example.com/home',
      expect: 'has_text',
      expected_text: 'Hi',
    });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('requires a locator');
  });

  it('动作失败时不误报成功', async () => {
    const result = await runAct({ count: 1 }, {
      action: 'act',
      act_action: 'navigate',
      selector: 'li',
      expect: 'has_count',
      expected_count: 1,
    });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('act navigate failed');
  });

  it('不支持的 act_action 明确报错', async () => {
    const result = await runAct({}, {
      action: 'act',
      act_action: 'assert',
      expect: 'visible',
      selector: '#x',
    });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('act does not support action "assert"');
  });
});
