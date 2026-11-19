/**
 * @jest-environment node
 */
// info 线上 computer 真机验收：从 buildIdeToolSet 驱动本地 Windows 桌面后端只读能力
// info 默认跳过；设置 YUAN_OMP_COMPUTER_TOOL_REAL_ACCEPT=1 且处于 Windows 交互式桌面时执行

const mockActualSubAgentCore = jest.requireActual('../subAgentCore');
const mockSharedRegistry = mockActualSubAgentCore.createSubAgentRegistry();

jest.mock('../subAgentCore', () => ({
  __esModule: true,
  ...mockActualSubAgentCore,
  createSubAgentRegistry: () => mockSharedRegistry,
}));
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  dynamicLogCreate: jest.fn(() => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  })),
}));
jest.mock('../../../core/modelFactory', () => ({ createLanguageModel: jest.fn() }));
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
jest.mock('../usageStatsService', () => ({ recordAgentLineDelta: jest.fn() }));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: () => null,
  getYunaWindowKindById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(),
}));
jest.mock('../../settings/capabilitySettingsCore', () => ({
  readCapabilitySettings: () => ({
    browserEngine: 'builtin',
    externalBrowserMode: 'auto',
    computerEnabled: true,
  }),
}));
jest.mock('../ideXdevSettingsCore', () => ({
  readIdeXdevSettings: () => ({ enabled: false, docsMode: 'catalog', inlineDevices: [] }),
  writeIdeXdevEnabled: jest.fn(),
}));
jest.mock('../../../../ai/tools/ide/IdeToolWorkerClient', () => ({
  getIdeToolWorkerClient: () => ({
    call: async () => {
      throw new Error('真机电脑工具不应回退到 worker');
    },
  }),
}));

import { buildIdeToolSet, type IdeInteractionContext } from '../ideChatService';

/** 是否执行真实桌面验收 */
const ACCEPT =
  process.env.YUAN_OMP_COMPUTER_TOOL_REAL_ACCEPT === '1' && process.platform === 'win32';
/** 真实用例入口 */
const realTest = ACCEPT ? it : it.skip;

/** 是否执行真实输入/剪贴板全链路（会改动系统剪贴板，默认关闭） */
const IO_ACCEPT =
  process.env.YUAN_OMP_COMPUTER_TOOL_IO_REAL_ACCEPT === '1' && process.platform === 'win32';

/** 真实输入/剪贴板全链路入口 */
const realIoTest = IO_ACCEPT ? it : it.skip;

/** 交互上下文 */
function interaction(): IdeInteractionContext {
  return {
    yunaWinId: 'win-real',
    threadId: 'thread-cu-real',
    signal: new AbortController().signal,
    confirmWrites: false,
    mistakeLimitEnabled: false,
    mistakeThreshold: 3,
    safety: {
      confirmWrites: false,
      mistakeLimitEnabled: false,
      mistakeThreshold: 3,
      shellPermissionMode: 'always',
      skipSafeShellCommandsConfirm: false,
      shouldAvoidPermissionPrompts: false,
      toolPermissionRules: [{ behavior: 'allow', toolName: 'computer' }],
    },
  };
}

describe('线上 computer 真机只读链路', () => {
  realIoTest(
    '真实剪贴板全链路：写入 → 读回 → 恢复原文本',
    async () => {
      const set = (await buildIdeToolSet(undefined, 'thread-cu-real', interaction())) as Record<
        string,
        unknown
      >;
      const tool = set['computer'] as {
        execute: (input: unknown) => Promise<{ value: Array<{ type: string; text?: string }> }>;
      };
      /** 拼接文本块 */
      const textOf = (result: { value: Array<{ type: string; text?: string }> }): string =>
        result.value
          .filter((block) => block.type === 'text')
          .map((block) => block.text ?? '')
          .join('\n');

      const original = await tool.execute({
        action: 'call',
        chain: [{ method: 'clipboard.read', args: [] }],
      });
      const originalBody = JSON.parse(textOf(original)) as { text?: string; truncated?: boolean };
      const marker = `OMPCHAIN${Date.now()}`;
      try {
        const written = await tool.execute({
          action: 'call',
          chain: [{ method: 'clipboard.write', args: [marker] }],
        });
        expect(textOf(written)).toContain(`"characters": ${marker.length}`);
        expect(textOf(written)).not.toContain(marker);

        const read = await tool.execute({
          action: 'call',
          chain: [{ method: 'clipboard.read', args: [] }],
        });
        expect(JSON.parse(textOf(read)).text).toBe(marker);
      } finally {
        // info 原文本未超限时恢复，避免污染用户剪贴板
        if (originalBody.truncated !== true && typeof originalBody.text === 'string') {
          await tool.execute({
            action: 'call',
            chain: [{ method: 'clipboard.write', args: [originalBody.text] }],
          });
        }
        await tool.execute({ action: 'close' });
      }
    },
    60_000,
  );

  realTest(
    '能力探测、显示器、窗口与应用列表均来自本地 Windows 后端',
    async () => {
      const set = (await buildIdeToolSet(undefined, 'thread-cu-real', interaction())) as Record<
        string,
        unknown
      >;
      const tool = set['computer'] as {
        execute: (input: unknown) => Promise<{ value: Array<{ type: string; text?: string }> }>;
      };
      /** 拼接文本块 */
      const textOf = (result: { value: Array<{ type: string; text?: string }> }): string =>
        result.value
          .filter((block) => block.type === 'text')
          .map((block) => block.text ?? '')
          .join('\n');

      const caps = await tool.execute({ action: 'capabilities' });
      const capsText = textOf(caps);
      expect(capsText).toContain('"backend": "windows"');

      const displays = await tool.execute({
        action: 'call',
        chain: [{ method: 'displays', args: [] }],
      });
      expect(textOf(displays)).toContain('"bounds"');

      const windows = await tool.execute({
        action: 'call',
        chain: [{ method: 'windows', args: [] }],
      });
      expect(textOf(windows)).toContain('"windows"');

      const apps = await tool.execute({
        action: 'call',
        chain: [{ method: 'apps.list', args: [] }],
      });
      expect(textOf(apps)).toContain('"applications"');
    },
    60_000,
  );
});
