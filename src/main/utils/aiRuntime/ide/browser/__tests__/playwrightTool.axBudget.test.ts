/**
 * @jest-environment node
 */
// info Playwright observe 主帧/深度预算测试：确认 CDP 请求带主帧与深度参数，节点预算生效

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

import { BROWSER_AX_DEFAULT_MAX_DEPTH } from '../browserAxSnapshot';
import { executePlaywrightTool } from '../playwrightTool';

/** 工具上下文 */
const ctx = { hostKey: 'host-ax', workspaceRoot: null };

/** 单次 CDP 命令记录 */
interface SendCall {
  method: string;
  params?: object;
}

/**
 * 构造只实现 observe 所需能力的假页面
 * @param nodes AX 节点数组
 */
function makeFakePage(nodes: unknown[]) {
  const sendCalls: SendCall[] = [];
  const page: Record<string, unknown> = {
    url: () => 'https://ax.example/',
    title: async () => 'AX Page',
    evaluate: async () => true,
    context: () => ({
      newCDPSession: async () => ({
        send: async (method: string, params?: object) => {
          sendCalls.push({ method, params });
          if (method === 'Page.getFrameTree') {
            return { frameTree: { frame: { id: 'FRAME-MAIN' } } };
          }
          if (method === 'Accessibility.getFullAXTree') {
            return { nodes };
          }
          return {};
        },
        detach: async () => undefined,
      }),
    }),
    on: () => page,
    once: () => page,
    off: () => page,
  };
  return { page: page as never, sendCalls };
}

/** 执行工具调用 */
function run(args: Record<string, unknown>) {
  return executePlaywrightTool({ id: 'ax', name: 'playwright', arguments: args }, ctx);
}

/**
 * 构造链式 AX 节点
 * @param depth 节点数
 */
function makeAxChain(depth: number): Array<Record<string, unknown>> {
  return Array.from({ length: depth }, (_, index) => {
    const id = String(index + 1);
    const hasChild = index + 1 < depth;
    return {
      nodeId: id,
      role: { value: index === 0 ? 'RootWebArea' : 'group' },
      name: { value: `node-${id}` },
      ...(hasChild ? { childIds: [String(index + 2)] } : {}),
    };
  });
}

describe('playwright observe AX 预算', () => {
  beforeEach(() => {
    ensureMock.mockReset();
    acquireMock.mockReset();
    statusMock.mockClear();
    ensureMock.mockResolvedValue({ ok: true, opened: false });
  });

  it('按主帧与深度预算请求 AX 树并限制节点数', async () => {
    const fake = makeFakePage(makeAxChain(40));
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });

    const result = await run({ action: 'snapshot', max_nodes: 4, max_chars: 4_000 });
    expect(result.isError).toBe(false);
    const axCall = fake.sendCalls.find((call) => call.method === 'Accessibility.getFullAXTree');
    expect(axCall?.params).toMatchObject({
      frameId: 'FRAME-MAIN',
      depth: BROWSER_AX_DEFAULT_MAX_DEPTH,
    });
    const body = JSON.parse(result.content) as {
      tree: string;
      truncated: boolean;
      nodeCount: number;
    };
    expect(body.nodeCount).toBeLessThanOrEqual(4);
    expect(body.truncated).toBe(true);
    expect(body.tree).toContain('truncated: nodes');
  });

  it('显式深度与字符预算透传到 AX 请求与输出', async () => {
    const fake = makeFakePage(makeAxChain(10));
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });

    const result = await run({
      action: 'snapshot',
      max_depth: 2,
      max_nodes: 100,
      max_chars: 160,
    });
    expect(result.isError).toBe(false);
    const axCall = fake.sendCalls.find((call) => call.method === 'Accessibility.getFullAXTree');
    expect(axCall?.params).toMatchObject({ frameId: 'FRAME-MAIN', depth: 2 });
    const body = JSON.parse(result.content) as { tree: string; truncated: boolean };
    expect(body.truncated).toBe(true);
    expect(body.tree.length).toBeLessThanOrEqual(160);
  });

  it('主帧信息不可用时仍按深度预算请求', async () => {
    const sendCalls: SendCall[] = [];
    const page: Record<string, unknown> = {
      url: () => 'https://ax.example/',
      title: async () => 'AX Page',
      evaluate: async () => true,
      context: () => ({
        newCDPSession: async () => ({
          send: async (method: string, params?: object) => {
            sendCalls.push({ method, params });
            if (method === 'Page.getFrameTree') {
              throw new Error('frame-tree-unavailable');
            }
            if (method === 'Accessibility.getFullAXTree') {
              return { nodes: makeAxChain(3) };
            }
            return {};
          },
          detach: async () => undefined,
        }),
      }),
      on: () => page,
      once: () => page,
      off: () => page,
    };
    acquireMock.mockResolvedValue({ page: page as never, context: {}, webContentsId: 1 });

    const result = await run({ action: 'snapshot' });
    expect(result.isError).toBe(false);
    const axCall = sendCalls.find((call) => call.method === 'Accessibility.getFullAXTree');
    expect(axCall?.params).toEqual({ depth: BROWSER_AX_DEFAULT_MAX_DEPTH });
  });
});
