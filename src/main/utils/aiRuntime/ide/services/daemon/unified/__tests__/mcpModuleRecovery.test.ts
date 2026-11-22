/**
 * @jest-environment node
 */
// mcp 模块端到端：真实 stdio 上游启动、崩溃重建与租约空闲停止。

import { MCP_MODULE_KIND } from '../../../../../mcp/host/contract';
import {
  createHarness,
  disposeHarness,
  isAlive,
  mcpParams,
  modulePids,
  TestTunnel,
  unitByKey,
  waitFor,
  type Harness,
} from './helpers/moduleE2eHarness';

// 子进程与重启等待需要更宽窗口
jest.setTimeout(30_000);

/** 判断是否为对象记录 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 查找指定 id 的 JSON-RPC 响应 */
function responseOf(tunnel: TestTunnel, id: number): Record<string, unknown> | undefined {
  return tunnel.messages().find((message) => message.id === id);
}

/** 读取工具调用的文本内容 */
function toolText(response: Record<string, unknown> | undefined): string | undefined {
  const result = response?.result;
  if (!isRecord(result) || !Array.isArray(result.content)) return undefined;
  const block = result.content[0];
  return isRecord(block) && typeof block.text === 'string' ? block.text : undefined;
}

/** 发送一条 JSON-RPC 消息 */
function send(tunnel: TestTunnel, id: number, method: string, params: unknown): void {
  tunnel.push(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
}

describe('mcp 模块端到端恢复', () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await createHarness();
  });

  afterEach(async () => {
    await disposeHarness(harness);
  });

  // 上游真实崩溃后，下一次请求拉起新进程；释放租约后上游进程不遗留
  it('上游崩溃后重建并在空闲时停止', async () => {
    const opened = await harness.table.open(harness.connection, {
      kind: MCP_MODULE_KIND,
      scope: { kind: 'global' },
      key: 'mcp-recovery',
      params: mcpParams(),
      awaitReady: true,
    });
    expect(opened.unit.state).toBe('ready');
    const tunnel = new TestTunnel();
    await harness.table.attach(opened.unit.id, undefined, tunnel);

    send(tunnel, 1, 'tools/list', {});
    await waitFor(() => responseOf(tunnel, 1) !== undefined);
    const tools = (responseOf(tunnel, 1)?.result as { tools?: unknown[] } | undefined)?.tools;
    expect(Array.isArray(tools)).toBe(true);

    send(tunnel, 2, 'tools/call', { name: 'pid', arguments: {} });
    await waitFor(() => responseOf(tunnel, 2) !== undefined);
    const firstPid = Number(toolText(responseOf(tunnel, 2)));
    expect(isAlive(firstPid)).toBe(true);
    expect(modulePids(harness, opened.unit.id)).toContain(firstPid);

    send(tunnel, 3, 'tools/call', { name: 'crash', arguments: {} });
    await waitFor(() => modulePids(harness, opened.unit.id).length === 0);

    send(tunnel, 4, 'tools/call', { name: 'pid', arguments: {} });
    await waitFor(() => responseOf(tunnel, 4) !== undefined);
    const secondPid = Number(toolText(responseOf(tunnel, 4)));
    expect(secondPid).not.toBe(firstPid);
    expect(isAlive(secondPid)).toBe(true);

    if (!opened.lease) throw new Error('expected lease');
    harness.table.release(harness.connection, opened.lease);
    await waitFor(() => unitByKey(harness, 'mcp-recovery')?.state === 'exited');
    await waitFor(() => !isAlive(secondPid));
  });
});
