/**
 * 工作区钩子服务单测：配置读取、审批落盘与执行接线。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  clearWorkspaceHooksApproval,
  ensureHooksApproved,
  readWorkspaceHooksConfig,
  readWorkspaceHooksStatus,
  runPreShutdownHooks,
  runSessionEndHooks,
} from '../hooksService';
import type { HookExecOutcome, HookExecutor } from '../hooksRunCore';

jest.mock('../../../../logger', () => ({
  aiLogger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { aiLogger } from '../../../../logger';

/** 临时目录句柄 */
let root = '';
/** 审批文件路径 */
let approvalPath = '';

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-hooks-'));
  approvalPath = path.join(root, 'approval.json');
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

/** 写入工作区钩子配置 */
async function writeHooksConfig(raw: string): Promise<void> {
  const dir = path.join(root, '.yuna');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'hooks.json'), raw, 'utf8');
}

/** 构造执行结果 */
function outcome(partial: Partial<HookExecOutcome>): HookExecOutcome {
  return { stdout: '', stderr: '', exitCode: 0, timedOut: false, ...partial };
}

describe('readWorkspaceHooksConfig', () => {
  it('缺失文件返回空配置', async () => {
    const result = await readWorkspaceHooksConfig(root);
    expect(result.exists).toBe(false);
    expect(result.config.hooks).toEqual([]);
  });

  it('损坏 JSON 返回解析错误', async () => {
    await writeHooksConfig('{ not json');
    const result = await readWorkspaceHooksConfig(root);
    expect(result.exists).toBe(true);
    expect(result.errors[0]).toContain('JSON 解析失败');
  });

  it('无工作区时无配置路径', async () => {
    const result = await readWorkspaceHooksConfig(null);
    expect(result.configPath).toBeNull();
    expect(result.configHash).toBe('');
  });
});

describe('ensureHooksApproved', () => {
  it('首次审批落盘后复用，配置变化需重新审批', async () => {
    const first = await ensureHooksApproved({
      workspaceRoot: root,
      configHash: 'h1',
      hookCount: 1,
      approvalPath,
      requestApproval: async () => true,
    });
    expect(first).toBe(true);
    let asked = 0;
    const second = await ensureHooksApproved({
      workspaceRoot: root,
      configHash: 'h1',
      hookCount: 1,
      approvalPath,
      requestApproval: async () => {
        asked += 1;
        return false;
      },
    });
    expect(second).toBe(true);
    expect(asked).toBe(0);
    const changed = await ensureHooksApproved({
      workspaceRoot: root,
      configHash: 'h2',
      hookCount: 1,
      approvalPath,
      requestApproval: async () => {
        asked += 1;
        return false;
      },
    });
    expect(changed).toBe(false);
    expect(asked).toBe(1);
  });

  it('拒绝不落盘，清除后状态复位', async () => {
    await writeHooksConfig(JSON.stringify({ hooks: [{ kind: 'pre-tool', command: 'echo' }] }));
    const status = await readWorkspaceHooksStatus({ workspaceRoot: root, enabled: true, approvalPath });
    expect(status.approved).toBe(false);
    await ensureHooksApproved({
      workspaceRoot: root,
      configHash: status.configHash,
      hookCount: status.config.hooks.length,
      approvalPath,
      requestApproval: async () => true,
    });
    expect((await readWorkspaceHooksStatus({ workspaceRoot: root, enabled: true, approvalPath })).approved).toBe(true);
    await clearWorkspaceHooksApproval({ workspaceRoot: root, approvalPath });
    expect((await readWorkspaceHooksStatus({ workspaceRoot: root, enabled: true, approvalPath })).approved).toBe(false);
  });
});

describe('runSessionEndHooks', () => {
  it('执行会话结束钩子并收集标注', async () => {
    await writeHooksConfig(JSON.stringify({ hooks: [{ kind: 'session-end', command: 'bye' }] }));
    const executor: HookExecutor = async () => outcome({ stdout: '{"note":"done"}' });
    const result = await runSessionEndHooks({ workspaceRoot: root, sessionId: 't1', executor });
    expect(result.notes).toEqual(['done']);
  });

  it('会话结束钩子的附加上下文显式丢弃并记录', async () => {
    await writeHooksConfig(JSON.stringify({ hooks: [{ kind: 'session-end', command: 'bye' }] }));
    const executor: HookExecutor = async () =>
      outcome({ stdout: '{"additionalContext":"额外规则"}' });
    await runSessionEndHooks({ workspaceRoot: root, sessionId: 't2', executor });
    expect(aiLogger.warn as jest.Mock).toHaveBeenCalledWith(
      expect.stringContaining('hook additional context discarded'),
      expect.objectContaining({
        phase: 'session-end',
        reason: 'no-next-turn-injection',
        additionalContext: ['额外规则'],
      }),
    );
  });
});

describe('runPreShutdownHooks', () => {
  it('退出前钩子显式拒绝时否决退出', async () => {
    await writeHooksConfig(
      JSON.stringify({
        hooks: [{ kind: 'pre-shutdown', name: 'guard-exit', command: 'guard' }],
      }),
    );
    const executor: HookExecutor = async () =>
      outcome({ stdout: '{"allow":false,"reason":"仍有未保存修改"}' });
    const result = await runPreShutdownHooks({ workspaceRoot: root, sessionId: 't1', executor });
    expect(result.allowed).toBe(false);
    expect(result.blockedBy).toBe('guard-exit');
    expect(result.reason).toBe('仍有未保存修改');
  });

  it('无退出前钩子时默认放行且不执行子进程', async () => {
    await writeHooksConfig(JSON.stringify({ hooks: [{ kind: 'pre-tool', command: 'echo' }] }));
    let calls = 0;
    const executor: HookExecutor = async () => {
      calls += 1;
      return outcome({});
    };
    const result = await runPreShutdownHooks({ workspaceRoot: root, sessionId: 't1', executor });
    expect(result.allowed).toBe(true);
    expect(calls).toBe(0);
  });
});
