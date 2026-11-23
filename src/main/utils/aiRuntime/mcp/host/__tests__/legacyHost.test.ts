/**
 * @jest-environment node
 */
// info P8-05 legacy 真实链路：initialize 适配、工具发现/调用、instance 归属与 roots

import path from 'node:path';
import type { McpStdioSpec } from '../contract';
import { McpLink } from '../link';
import { LocalMcpHost } from '../local';
import { McpStore } from '../store';

// info 进程环境转字符串字典
function stringEnv(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    const value = process.env[key];
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

// info legacy 夹具 spec
function fixtureSpec(): McpStdioSpec {
  return {
    transport: 'stdio',
    command: process.execPath,
    args: [path.join(__dirname, 'fixtures', 'legacyStdioServer.mjs')],
    cwd: process.cwd(),
    env: { FIXTURE: 'legacy' },
    spawnEnv: { ...stringEnv(), FIXTURE: 'legacy' },
    timeoutMs: 10000,
    requestIdFormat: 'number',
  };
}

// info 取结果文本
function textOf(result: Record<string, unknown>): string {
  const content = result.content;
  if (!Array.isArray(content)) return '';
  const first = content[0];
  if (typeof first !== 'object' || first === null) return '';
  const text = (first as { text?: unknown }).text;
  return typeof text === 'string' ? text : '';
}

// info legacy 统计结果
interface LegacyStats {
  pid: number;
  initialize: number;
  list: number;
  call: number;
  roots: Array<{ uri: string }>;
}

describe('MCP host legacy link', () => {
  // info legacy 需要 initialize；同一 instance 共享，不同 instance 独立
  it('同 instance 共享 legacy unit，不同 instance 独立', async () => {
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = fixtureSpec();
    const resolved = await host.resolve(spec);
    expect(resolved.era).toBe('legacy');

    const linkA = await McpLink.open({
      host,
      spec,
      era: 'legacy',
      name: 'legacy-fixture',
      instance: 'manager-a',
      idleMs: 0,
    });
    const linkB = await McpLink.open({
      host,
      spec,
      era: 'legacy',
      name: 'legacy-fixture',
      instance: 'manager-a',
      idleMs: 0,
    });
    const linkC = await McpLink.open({
      host,
      spec,
      era: 'legacy',
      name: 'legacy-fixture',
      instance: 'manager-b',
      idleMs: 0,
    });

    try {
      // info 在第一次请求前声明 roots，legacy 初始化后会读取
      linkA.setRoots([{ uri: 'file:///workspace/a', name: 'a' }]);
      await new Promise((resolve) => setTimeout(resolve, 10));

      const toolsA = await linkA.listTools();
      expect(Array.isArray(toolsA.tools)).toBe(true);
      const toolsB = await linkB.listTools();
      expect((toolsB.tools as unknown[]).length).toBe(5);

      const statsA = JSON.parse(textOf(await linkA.callTool('stats'))) as LegacyStats;
      const statsB = JSON.parse(textOf(await linkB.callTool('stats'))) as LegacyStats;
      expect(statsA.pid).toBe(statsB.pid);
      expect(statsA.initialize).toBe(1);
      expect(statsA.roots).toEqual([{ uri: 'file:///workspace/a', name: 'a' }]);

      await linkC.listTools();
      const statsC = JSON.parse(textOf(await linkC.callTool('stats'))) as LegacyStats;
      expect(statsC.pid).not.toBe(statsA.pid);
      expect(statsC.initialize).toBe(1);
    } finally {
      linkA.close();
      linkB.close();
      linkC.close();
      await host.dispose();
    }
  });

  // info legacy 未实现的 resources/templates/list 映射为空列表
  it('resources/templates/list 缺失时返回空列表', async () => {
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = fixtureSpec();
    const link = await McpLink.open({
      host,
      spec,
      era: 'legacy',
      name: 'legacy-fixture',
      instance: 'manager-a',
      idleMs: 0,
    });
    try {
      const result = await link.request('resources/templates/list');
      expect(result.resourceTemplates).toEqual([]);
      expect(result.resultType).toBe('complete');
    } finally {
      link.close();
      await host.dispose();
    }
  });
});
