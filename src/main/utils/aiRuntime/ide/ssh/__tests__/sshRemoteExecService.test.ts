/**
 * SSH 远端一次性执行测试：超时/中止只终止本次 exec 进程，输出按上限截断。
 */
import { EventEmitter } from 'node:events';

import { createEmptySshConfigDirectives } from '../sshConfigCore';

jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
}));

import { spawn } from 'node:child_process';
import {
  runSshRemoteCommand,
  setSshRemoteExecTimeoutMsForTests,
  SshRemoteTimeoutError,
} from '../sshRemoteExecService';

const mockedSpawn = spawn as jest.Mock;

/** 假子进程（stdout/stderr 事件 + kill 记录） */
class FakeChildProcess extends EventEmitter {
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  readonly kill = jest.fn(() => true);
}

/** 测试执行目标（Windows 平台避开真正的控制目录创建） */
const TARGET = {
  sshHost: 'example.com',
  sshPort: 22,
  sshUser: 'deploy',
};

/** 等待一个宏任务让监听器挂载 */
function tick(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe('SSH 远端一次性执行', () => {
  let child: FakeChildProcess;

  beforeEach(() => {
    child = new FakeChildProcess();
    mockedSpawn.mockReturnValue(child);
  });

  afterEach(() => {
    jest.clearAllMocks();
    setSshRemoteExecTimeoutMsForTests();
  });

  it('成功：收集输出并按退出码结算（命令作为最后一个参数）', async () => {
    const pending = runSshRemoteCommand({
      target: TARGET,
      command: 'echo ok',
      home: '/home/tester',
      platform: 'win32',
      config: createEmptySshConfigDirectives(),
    });
    await tick();
    child.stdout.emit('data', Buffer.from('/a.ts:1:ok\n'));
    child.emit('close', 0);
    await expect(pending).resolves.toEqual({
      stdout: '/a.ts:1:ok\n',
      stderr: '',
      code: 0,
      truncated: false,
    });
    const args = mockedSpawn.mock.calls[0]?.[1] as string[];
    expect(args[args.length - 1]).toBe('echo ok');
  });

  it('超时：终止本次进程并以超时错误收口', async () => {
    const pending = runSshRemoteCommand({
      target: TARGET,
      command: 'rg needle',
      home: '/home/tester',
      platform: 'win32',
      config: createEmptySshConfigDirectives(),
      timeoutMs: 20,
    });
    await expect(pending).rejects.toBeInstanceOf(SshRemoteTimeoutError);
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('中止：立即终止本次进程且不影响其他执行（取消隔离）', async () => {
    const controller = new AbortController();
    const first = runSshRemoteCommand({
      target: TARGET,
      command: 'rg needle',
      signal: controller.signal,
      home: '/home/tester',
      platform: 'win32',
      config: createEmptySshConfigDirectives(),
    });
    await tick();
    controller.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');

    const secondChild = new FakeChildProcess();
    mockedSpawn.mockReturnValueOnce(secondChild);
    const second = runSshRemoteCommand({
      target: TARGET,
      command: 'rg other',
      home: '/home/tester',
      platform: 'win32',
      config: createEmptySshConfigDirectives(),
    });
    await tick();
    secondChild.stdout.emit('data', Buffer.from('/b.ts:1:other\n'));
    secondChild.emit('close', 0);
    await expect(second).resolves.toMatchObject({ code: 0, stdout: '/b.ts:1:other\n' });
  });

  it('输出上限：超限截断并标记 truncated', async () => {
    const pending = runSshRemoteCommand({
      target: TARGET,
      command: 'find .',
      home: '/home/tester',
      platform: 'win32',
      config: createEmptySshConfigDirectives(),
      maxOutputBytes: 4,
    });
    await tick();
    child.stdout.emit('data', Buffer.from('abcdefghij'));
    child.emit('close', 0);
    await expect(pending).resolves.toMatchObject({ stdout: 'abcd', truncated: true });
  });
});
