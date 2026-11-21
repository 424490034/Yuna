/**
 * @jest-environment node
 */
// info P8-05 link：deadline、取消、进度与状态通知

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

// info 夹具 spec
function fixtureSpec(): McpStdioSpec {
  return {
    transport: 'stdio',
    command: process.execPath,
    args: [path.join(__dirname, 'fixtures', 'modernStdioServer.mjs')],
    cwd: process.cwd(),
    env: { FIXTURE: 'modern' },
    spawnEnv: { ...stringEnv(), FIXTURE: 'modern' },
    timeoutMs: 10000,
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

describe('McpLink', () => {
  // info deadline 超时后连接仍可用
  it('deadline 超时后连接可继续使用', async () => {
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = fixtureSpec();
    const link = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'modern-fixture',
      instance: 'session-a',
      idleMs: 0,
    });
    try {
      await expect(link.callTool('slow', {}, { deadlineMs: 50 })).rejects.toMatchObject({
        name: 'TimeoutError',
      });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(textOf(await link.callTool('echo', { text: 'ok' }))).toBe('ok');
    } finally {
      link.close();
      await host.dispose();
    }
  });

  // info 用户取消后连接仍可用
  it('用户取消请求', async () => {
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = fixtureSpec();
    const link = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'modern-fixture',
      instance: 'session-a',
      idleMs: 0,
    });
    try {
      const controller = new AbortController();
      const pending = link.callTool('slow', {}, { signal: controller.signal });
      setTimeout(() => controller.abort(new Error('user cancel')), 20);
      await expect(pending).rejects.toThrow('user cancel');
      expect(textOf(await link.callTool('echo', { text: 'after' }))).toBe('after');
    } finally {
      link.close();
      await host.dispose();
    }
  });

  // info 进度帧按 token 路由到原请求
  it('转发进度通知', async () => {
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = fixtureSpec();
    const link = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'modern-fixture',
      instance: 'session-a',
      idleMs: 0,
    });
    try {
      const frames: Array<{ progress: number; message?: string }> = [];
      const result = await link.callTool('progress', {}, {
        onProgress: (progress) => {
          frames.push({
            progress: Number(progress.progress),
            message: typeof progress.message === 'string' ? progress.message : undefined,
          });
        },
      });
      expect(textOf(result)).toBe('progressed');
      expect(frames).toEqual([
        { progress: 1, message: 'first' },
        { progress: 2, message: 'second' },
      ]);
    } finally {
      link.close();
      await host.dispose();
    }
  });

  // info 状态通知包含 running 与 pid
  it('接收 status 通知', async () => {
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = fixtureSpec();
    const link = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'modern-fixture',
      instance: 'session-a',
      idleMs: 0,
    });
    try {
      await link.callTool('pid');
      expect(link.status?.state).toBe('running');
      expect(typeof link.status?.pid).toBe('number');
      expect(link.status?.links).toBe(1);
    } finally {
      link.close();
      await host.dispose();
    }
  });
});
