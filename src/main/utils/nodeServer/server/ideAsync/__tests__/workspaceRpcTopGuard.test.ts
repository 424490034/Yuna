/**
 * workspaceRpc 顶层异常守卫测试。
 *
 * 场景矩阵：
 * - 入口段异常（快照读取抛错）→ 结构化 ok:false + errorLogger 落堆栈（不再透传 HTTP 500）
 * - 正常调用不受守卫影响（handler 结果原样返回）
 * - 未知动作维持既有 unknown-ide-workspace-action 契约
 */

// info 必须先于 workspaceRpc 依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

// info 隔离重依赖链：ideChatService→p-queue(ESM) 无法被 jest 解析，本测试仅消费工作区接口
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-topguard-test-attachments'),
}));
jest.mock('../../../../aiRuntime/ide/chat/gitContextBlock', () => ({
  clearGitContextCacheForRoot: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/memory/memdir', () => ({
  buildMemoryEntrypoint: jest.fn(),
  MEMORY_DIR: '.yuna/memory',
  MEMORY_ENTRYPOINT_NAME: 'AGENTS.md',
  scanMemoryTopicFiles: jest.fn(() => []),
}));
jest.mock('../../../../aiRuntime/ide/chat/extractSkillsCore', () => ({
  migrateLegacyAutoSkillDirs: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/chat/diskSkillsCompatCore', () => ({
  listDiskSkillsCompat: jest.fn(() => []),
}));
// info chatRpc 顶层副作用链会拖入 better-sqlite3（本机 ABI 与 jest node 不匹配）：隔离知识回写链
jest.mock('../../../../aiRuntime/ide/knowledge/knowledgeWritebackService', () => ({
  enqueueTurnWriteback: jest.fn(),
  initKnowledgeWritebackWorker: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/knowledge/knowledgeWritebackEvents', () => ({
  setKnowledgeWritebackEventSink: jest.fn(),
}));
// info osaBindingGuard → osaServerHost → SuperAgentServiceRuntime → io(better-sqlite3)：同样隔离
jest.mock('../../../../osa/serverHost/osaServerHost', () => ({
  osaServerPort: () => null,
}));
// info osaIdeBridge → chatRpc（顶层 restoreSubagentsFromDisk 副作用 + ideChatService 重链）：隔离
jest.mock('../osaIdeBridge', () => ({
  ideBridgeToken: () => null,
  newIdeBridgeToken: jest.fn(() => ''),
  osaIdeBridgeMiddleware: jest.fn(),
}));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: jest.fn(() => null),
  broadcastToYunaWindows: jest.fn(),
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));
// info errorLogger 替身：断言顶层异常落日志（含 action 与堆栈）
jest.mock('../../../../logger', () => ({
  errorLogger: { error: jest.fn() },
  aiLogger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));
// info redactSensitiveInfo 真实实现依赖 errors 模块初始化，替身为透传便于断言原始消息
jest.mock('../../../../ai/errors', () => ({
  redactSensitiveInfo: (text: string): string => text,
}));

import workspaceRpc from '../workspaceRpc';
import { errorLogger } from '../../../../logger';

type Props = Parameters<typeof workspaceRpc>[0];

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[] = []): Props {
  return {
    requestBody: { body: { action, args } },
  } as unknown as Props;
}

beforeEach(() => {
  (errorLogger.error as jest.Mock).mockClear();
});

describe('workspaceRpc 顶层异常守卫', () => {
  it('入口段异常（快照读取抛错）→ 结构化 ok:false 且 errorLogger 落堆栈', async () => {
    // info 仅本用例临时替换 readSnapshot：恢复入口段真实异常路径
    const snapshotMod = await import('../workspaceSnapshot');
    const original = snapshotMod.readWorkspaceSnapshotV2;
    const spy = jest
      .spyOn(snapshotMod, 'readWorkspaceSnapshotV2')
      .mockImplementation(() => {
        throw new Error('snapshot-store-broken');
      });
    try {
      const r = await workspaceRpc(makeProps('fs:listDir', ['']));
      expect(r.ok).toBe(false);
      expect(r.error).toBe('workspace-rpc-internal-error');
      expect(errorLogger.error).toHaveBeenCalledTimes(1);
      const logged = (errorLogger.error as jest.Mock).mock.calls[0]?.[0] as string;
      expect(logged).toContain('[WORKSPACE_RPC_ERROR]');
      expect(logged).toContain('action=fs:listDir');
      expect(logged).toContain('snapshot-store-broken');
      expect(logged).toContain('stack=');
    } finally {
      spy.mockRestore();
      void original;
    }
  });

  it('正常调用不受守卫影响（未知动作契约原样返回）', async () => {
    const r = await workspaceRpc(makeProps('not-exist-action'));
    expect(r.ok).toBe(false);
    expect(String(r.error)).toContain('unknown-ide-workspace-action');
    expect(errorLogger.error).not.toHaveBeenCalled();
  });
});
