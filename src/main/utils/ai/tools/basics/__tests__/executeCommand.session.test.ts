// info executeCommand 使用会话型 PowerShell 的接入测试
jest.mock('../../../../nodeServer/mainWindow', () => ({
  __esModule: true,
  default: {
    resolveAiHelperWorkspaceDir: jest.fn(async () => process.cwd()),
  },
}));
jest.mock('../../../utils/interaction', () => ({
  requestConfirmation: jest.fn(async () => true),
}));
jest.mock('../executeCommandShell', () => ({
  getShellConfig: jest.fn(() => ({
    shell: 'C:\\Windows\\System32\\WindowsPowerShell\\7\\pwsh.exe',
    args: ['-NoProfile', '-NonInteractive', '-Command'],
  })),
  translateCommandForShell: jest.fn((command: string) => command),
  withPowerShellStartupEnvironment: jest.fn(
    (env: NodeJS.ProcessEnv) => env,
  ),
}));
jest.mock('../executeCommandProcess', () => ({
  runCommandWithTimeout: jest.fn(),
}));
jest.mock('../executeCommandPowerShellSession', () => ({
  runPersistentPowerShellCommand: jest.fn(),
}));

import { executeCommand } from '../executeCommand';
import { runCommandWithTimeout } from '../executeCommandProcess';
import { runPersistentPowerShellCommand } from '../executeCommandPowerShellSession';
import { runWithRequestContext } from '../../../../aiRuntime/core/requestContext';

/** 会话命令执行结果 */
const persistentResult = {
  stdout: '42\n',
  stderr: '',
  code: 0,
  signal: null,
  killed: false,
  termination: 'exit' as const,
  cwd: `${process.cwd()}\\nested`,
};

/** 一次性命令执行结果 */
const oneShotResult = {
  stdout: 'fallback\n',
  stderr: '',
  code: 0,
  signal: null,
  killed: false,
  termination: 'exit' as const,
};

describe('executeCommand 会话接入', () => {
  beforeEach(() => {
    jest.mocked(runPersistentPowerShellCommand).mockReset();
    jest.mocked(runCommandWithTimeout).mockReset();
    jest.mocked(runPersistentPowerShellCommand).mockResolvedValue(persistentResult);
    jest.mocked(runCommandWithTimeout).mockResolvedValue(oneShotResult);
  });

  it('带工具的会话键只走持久 PowerShell 并返回实际目录', async () => {
    const controller = new AbortController();
    const result = (await executeCommand.executeWithContext?.(
      { command: 'Write-Output 42', needConfirm: false, timeoutMs: 1200 },
      {
        toolCallId: 'call-1',
        runId: '',
        sessionKey: 'conversation-7',
        signal: controller.signal,
        timestamp: Date.now(),
      },
    )) as { status: string; details?: { cwd: string } };
    expect(runPersistentPowerShellCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionKey: 'conversation-7',
        command: 'Write-Output 42',
        timeoutMs: 1200,
        cwd: process.cwd(),
        signal: controller.signal,
      }),
    );
    expect(runCommandWithTimeout).not.toHaveBeenCalled();
    expect(result.status).toBe('ok');
    expect(result.details?.cwd).toBe(persistentResult.cwd);
  });

  it('异步上下文中的会话键同样启用持久 PowerShell', async () => {
    await runWithRequestContext({ conversationId: 'conversation-context' }, async () => {
      await executeCommand.execute({ command: 'Write-Output 42', needConfirm: false });
    });
    expect(runPersistentPowerShellCommand).toHaveBeenCalledWith(
      expect.objectContaining({ sessionKey: 'conversation-context' }),
    );
  });

  it('执行上下文仅提供请求元数据时仍能启用持久 PowerShell', async () => {
    await executeCommand.executeWithContext?.(
      { command: 'Write-Output 42', needConfirm: false },
      {
        toolCallId: 'call-meta',
        runId: '',
        sessionKey: '',
        timestamp: Date.now(),
        metadata: {
          requestContext: { conversationId: 'conversation-metadata' },
        },
      },
    );
    expect(runPersistentPowerShellCommand).toHaveBeenCalledWith(
      expect.objectContaining({ sessionKey: 'conversation-metadata' }),
    );
  });

  it('无法确定会话键时回退一次性 PowerShell', async () => {
    const result = (await executeCommand.execute({
      command: 'Write-Output fallback',
      needConfirm: false,
    })) as { status: string; details?: { stdout: string } };
    expect(runPersistentPowerShellCommand).not.toHaveBeenCalled();
    expect(runCommandWithTimeout).toHaveBeenCalledTimes(1);
    expect(result.status).toBe('ok');
    expect(result.details?.stdout).toBe('fallback\n');
  });
});
