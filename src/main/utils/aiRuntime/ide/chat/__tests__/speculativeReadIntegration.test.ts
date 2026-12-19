/**
 * 推测读端到端接线集成单测 — 工具集登记 → 会话流式入队 → 分发接缝认领复用
 *
 * 覆盖：read 工具增量参数提前入队、toolCallId 分发认领命中（暂存结果复用 + committed 遥测）、
 * 提交补登 seen；无会话时直通常规执行。
 */

// info 共享注册表：ideChatService 模块内单例与测试用例同口径（factory 引用约定 mock 前缀）
const mockActualSubAgentCore = jest.requireActual('../subAgentCore');
const mockSharedRegistry = mockActualSubAgentCore.createSubAgentRegistry();

jest.mock('../subAgentCore', () => ({
  __esModule: true,
  ...mockActualSubAgentCore,
  createSubAgentRegistry: () => mockSharedRegistry,
}));

// info 重依赖链切断：logger / 模型工厂 / token 刷新 / 技能 / MCP / 快照服务
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  dynamicLogCreate: jest.fn(() => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() })),
}));
jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(),
}));
jest.mock('../providerTokenRefreshService', () => ({
  ensureFreshIdeProviderToken: jest.fn(),
}));
jest.mock('../../../skills/SkillManagerService', () => ({
  getInheritedSkillsForConsumer: jest.fn(async () => []),
}));
jest.mock('../../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: { getAllRuntimeInfos: () => ({}), onStatusChanged: () => () => undefined },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../agentSnapshotService', () => ({
  buildPendingPatchesForThread: jest.fn(() => []),
  captureShellGitState: jest.fn(),
  recordShellWorkspaceSnapshots: jest.fn(),
  registerSnapshotBeforeWrite: jest.fn(),
}));
jest.mock('../usageStatsService', () => ({
  recordAgentLineDelta: jest.fn(),
}));
// info 切断 yunaAppWindow → main.ts → bootstrapUserData 启动链（app.setPath 副作用）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: () => null,
  // info 会话来源判定（Edge 独立浏览器宿主）：默认非 Edge 窗口
  getYunaWindowKindById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));
jest.mock('../../../core/tools/mcp/resolveAssistantMcpTools', () => ({
  ...jest.requireActual('../../../core/tools/mcp/resolveAssistantMcpTools'),
  resolveAssistantMcpTools: jest.fn(async () => ({
    servers: [],
    tools: [],
  })),
}));
// info native 五件套替换：read 以真实文件读取为主（其余空执行），供端到端认领校验
jest.mock('../ideNativeTools', () => {
  const fsSync = jest.requireActual('node:fs') as typeof import('node:fs');
  const pathMod = jest.requireActual('node:path') as typeof import('node:path');
  const zMod = jest.requireActual('zod') as typeof import('zod');
  return {
    ...jest.requireActual('../ideNativeTools'),
    buildIdeNativeToolEntries: jest.fn(
      async (options: { workspaceRoot: string }) => ({
        read: {
          description: 'native read',
          inputSchema: zMod.z.object({ path: zMod.z.string() }),
          execute: async (params: { path: string }) =>
            `native:${fsSync.readFileSync(pathMod.resolve(options.workspaceRoot, params.path), 'utf8')}`,
        },
        write: { description: 'native write', inputSchema: zMod.z.object({}), execute: async () => '' },
        edit: { description: 'native edit', inputSchema: zMod.z.object({}), execute: async () => '' },
        grep: { description: 'native grep', inputSchema: zMod.z.object({}), execute: async () => '' },
        glob: { description: 'native glob', inputSchema: zMod.z.object({}), execute: async () => '' },
      }),
    ),
  };
});

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildIdeToolSet } from '../ideChatService';
import { hasSeenCurrentVersion } from '../ideReadFileCache';
import {
  resolveToolConversationScopeKey,
  runInToolConversationScope,
} from '../toolConversationScopeCore';
import {
  clearActiveSpeculativeCoordinators,
  clearSpeculativeReadSetups,
  openSpeculativeReadSession,
} from '../speculativeReadSession';
import type { SpeculativeExecutionTelemetry } from '../speculativeExecutionCore';

/** 等待微任务清空（会话入队内部首个 await 后候选登记生效） */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('推测读端到端接线', () => {
  let root = '';
  let telemetry: SpeculativeExecutionTelemetry[] = [];

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'spec-read-int-'));
    await fs.writeFile(path.join(root, 'hello.ts'), 'integration-content');
    telemetry = [];
  });

  afterEach(async () => {
    clearActiveSpeculativeCoordinators();
    clearSpeculativeReadSetups();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('增量入队 → 分发认领命中：结果复用、committed 遥测、提交补登 seen', async () => {
    const set = (await buildIdeToolSet(root, 'thread-int')) as Record<string, unknown>;
    const readTool = set.read as {
      execute: (input: unknown, options?: { toolCallId?: string }) => Promise<unknown>;
    };
    const session = openSpeculativeReadSession({
      key: 'thread-int',
      enabled: true,
      onTelemetry: (event) => telemetry.push(event),
    });
    expect(session).toBeDefined();
    session?.onToolInputStart('tc1', 'read');
    session?.onToolInputDelta('tc1', '{"path":"hello');
    session?.onToolInputDelta('tc1', '.ts"}');
    await flush();
    const result = await readTool.execute({ path: 'hello.ts' }, { toolCallId: 'tc1' });
    expect(result).toBe('native:integration-content');
    expect(
      telemetry.some((event) => event.outcome === 'committed' && event.toolName === 'read'),
    ).toBe(true);
    const abs = path.resolve(root, 'hello.ts');
    const stat = await fs.stat(abs);
    // info 已读登记按工具会话作用域隔离：主轮作用域内校验（与工具执行期同域）
    const mainScopeKey = resolveToolConversationScopeKey({ threadId: 'thread-int' });
    expect(
      await runInToolConversationScope(mainScopeKey, async () => hasSeenCurrentVersion(abs, stat)),
    ).toBe(true);
    session?.close('test done');
  });

  it('无会话时 read 直通常规执行（无候选、无遥测）', async () => {
    const set = (await buildIdeToolSet(root, 'thread-plain')) as Record<string, unknown>;
    const readTool = set.read as {
      execute: (input: unknown, options?: { toolCallId?: string }) => Promise<unknown>;
    };
    const result = await readTool.execute({ path: 'hello.ts' }, { toolCallId: 'tc9' });
    expect(result).toBe('native:integration-content');
    expect(telemetry).toEqual([]);
  });

  it('参数漂移回退：入队后最终参数不一致，认领拒绝并执行真实读', async () => {
    const set = (await buildIdeToolSet(root, 'thread-fp')) as Record<string, unknown>;
    const readTool = set.read as {
      execute: (input: unknown, options?: { toolCallId?: string }) => Promise<unknown>;
    };
    const session = openSpeculativeReadSession({
      key: 'thread-fp',
      enabled: true,
      onTelemetry: (event) => telemetry.push(event),
    });
    session?.onToolInputStart('tc2', 'read');
    session?.onToolInputDelta('tc2', '{"path":"hello.ts"}');
    await flush();
    session?.onToolCallFinal('tc2', 'read', { path: 'other.ts' });
    // info other.ts 不存在：真实执行抛错即证明回退生效（未复用暂存结果）
    await expect(
      readTool.execute({ path: 'other.ts' }, { toolCallId: 'tc2' }),
    ).rejects.toThrow();
    expect(
      telemetry.some(
        (event) => event.outcome === 'discarded' && event.reason === 'final_call_changed',
      ),
    ).toBe(true);
    session?.close('test done');
  });
});
