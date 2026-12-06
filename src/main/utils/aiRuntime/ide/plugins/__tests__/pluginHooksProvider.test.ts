/**
 * @jest-environment node
 */
/**
 * pluginHooksProvider 工作流门控测试：无归属钩子恒放行、归属钩子按初始化状态放行。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 运行态桩（用例内按需替换） */
const mockRuntimeState = {
  hooks: [] as Array<{
    name: string;
    kind: 'pre-tool';
    matcher: string;
    command: string;
    timeoutMs: number;
    enabled: boolean;
    workflowId?: string;
  }>,
};

jest.mock('../pluginRuntimeService', () => ({
  getPluginRuntimeState: jest.fn(async () => mockRuntimeState),
}));

import { toHookConfigEntries } from '../pluginHooksProvider';

/** 每个用例独立临时工作区 */
let workspaceRoot = '';

beforeEach(() => {
  workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-gate-'));
  mockRuntimeState.hooks = [];
});

afterEach(() => {
  fs.rmSync(workspaceRoot, { recursive: true, force: true });
});

/** 写入工作区初始化清单 */
function writeInitialized(ids: readonly string[]): void {
  fs.mkdirSync(path.join(workspaceRoot, '.yuna'), { recursive: true });
  fs.writeFileSync(
    path.join(workspaceRoot, '.yuna', 'workflows.json'),
    JSON.stringify({ workflows: ids.map((id) => ({ id, initializedAt: 't' })) }),
    'utf8',
  );
}

describe('toHookConfigEntries 工作流门控', () => {
  it('无归属钩子始终并入', async () => {
    mockRuntimeState.hooks = [
      { name: 'plain', kind: 'pre-tool', matcher: '*', command: 'echo a', timeoutMs: 1000, enabled: true },
    ];
    const entries = await toHookConfigEntries(workspaceRoot);
    expect(entries.map((entry) => entry.name)).toEqual(['plain']);
  });

  it('归属工作流未初始化时该钩子被过滤', async () => {
    mockRuntimeState.hooks = [
      {
        name: 'guarded',
        kind: 'pre-tool',
        matcher: '*',
        command: 'echo g',
        timeoutMs: 1000,
        enabled: true,
        workflowId: 'idea',
      },
    ];
    expect(await toHookConfigEntries(workspaceRoot)).toEqual([]);
  });

  it('工作流初始化后其钩子并入', async () => {
    writeInitialized(['idea']);
    mockRuntimeState.hooks = [
      {
        name: 'guarded',
        kind: 'pre-tool',
        matcher: '*',
        command: 'echo g',
        timeoutMs: 1000,
        enabled: true,
        workflowId: 'idea',
      },
      {
        name: 'other-guard',
        kind: 'pre-tool',
        matcher: '*',
        command: 'echo o',
        timeoutMs: 1000,
        enabled: true,
        workflowId: 'other',
      },
    ];
    const entries = await toHookConfigEntries(workspaceRoot);
    expect(entries.map((entry) => entry.name)).toEqual(['guarded']);
  });

  it('无工作区时归属钩子全部过滤', async () => {
    mockRuntimeState.hooks = [
      {
        name: 'guarded',
        kind: 'pre-tool',
        matcher: '*',
        command: 'echo g',
        timeoutMs: 1000,
        enabled: true,
        workflowId: 'idea',
      },
    ];
    expect(await toHookConfigEntries(null)).toEqual([]);
  });

  it('条目形状转换保持各字段（不含门控字段）', async () => {
    mockRuntimeState.hooks = [
      { name: 'plain', kind: 'pre-tool', matcher: 'bash', command: 'echo a', timeoutMs: 2500, enabled: false },
    ];
    const [entry] = await toHookConfigEntries(workspaceRoot);
    expect(entry).toEqual({
      name: 'plain',
      kind: 'pre-tool',
      matcher: 'bash',
      command: 'echo a',
      timeoutMs: 2500,
      enabled: false,
    });
    expect('workflowId' in entry).toBe(false);
  });
});
