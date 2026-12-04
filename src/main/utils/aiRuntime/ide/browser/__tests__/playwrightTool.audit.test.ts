/**
 * @jest-environment node
 */
// info Playwright audit 动作测试：真实走 CDP AX 快照并产出审计摘要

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

import { executePlaywrightTool } from '../playwrightTool';
import type { BrowserAxNode } from '../browserAxSnapshot';

/** 工具上下文 */
const ctx = { hostKey: 'host-audit', workspaceRoot: null };

/** 被调用过的 CDP 方法名 */
const cdpMethods: string[] = [];

/** 构造返回固定 AX 节点的可控 Page 替身 */
function makeAuditPage(nodes: BrowserAxNode[]) {
  const page: Record<string, unknown> = {
    url: () => 'https://example.com/',
    title: async () => 'Audit Page',
    evaluate: async () => true,
    context: () => ({
      newCDPSession: async () => ({
        send: async (method: string) => {
          cdpMethods.push(method);
          if (method === 'Page.getFrameTree') {
            return { frameTree: { frame: { id: 'frame-main' } } };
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
  return page as never;
}

/** 调用 audit 动作并返回解析后的载荷 */
async function runAudit(nodes: BrowserAxNode[]): Promise<Record<string, unknown>> {
  acquireMock.mockResolvedValue({ page: makeAuditPage(nodes), context: {}, webContentsId: 1 });
  const result = await executePlaywrightTool(
    { id: 'p', name: 'playwright', arguments: { action: 'audit' } },
    ctx,
  );
  expect(result.isError).toBe(false);
  return JSON.parse(result.content) as Record<string, unknown>;
}

describe('playwright audit 动作', () => {
  beforeEach(() => {
    ensureMock.mockReset();
    acquireMock.mockReset();
    statusMock.mockClear();
    cdpMethods.length = 0;
    ensureMock.mockResolvedValue({ ok: true, opened: false });
  });

  it('真实读取 CDP AX 快照并输出严重度统计与摘要', async () => {
    const payload = await runAudit([
      { nodeId: '1', role: { value: 'button' } },
      { nodeId: '2', role: { value: 'heading' } },
      { nodeId: '3', role: { value: 'img' } },
      { nodeId: '4', role: { value: 'navigation' }, name: { value: '主导航' } },
      { nodeId: '5', role: { value: 'navigation' }, name: { value: '主导航' } },
    ]);

    expect(cdpMethods).toContain('Accessibility.getFullAXTree');
    expect(payload.nodeCount).toBe(5);
    expect(payload.issueCount).toBe(4);
    expect(payload.severityCounts).toEqual({
      critical: 2,
      serious: 0,
      moderate: 2,
      minor: 0,
    });
    expect(String(payload.summary)).toContain('Accessibility audit: 4 issue(s)');
    expect(String(payload.summary)).toContain('Top 4 issue(s):');
  });

  it('空 AX 树输出无问题摘要', async () => {
    const payload = await runAudit([]);

    expect(payload.issueCount).toBe(0);
    expect(String(payload.summary)).toContain('No accessibility issues found.');
  });
});
