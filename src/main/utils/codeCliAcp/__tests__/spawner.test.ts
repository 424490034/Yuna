// info CliSpawner 测试：Windows 进程树强杀 / 非 Windows 进程组杀 / 退出等待

import { EventEmitter } from 'node:events';
import type { CliSpawnSpec } from '../../../../shared/types/codeCliAcp';

// info spawn/exec mock 置于工厂内（实现以命名导入绑定，工厂返回值直接替换模块导出）
const spawnMock = jest.fn();
const execMock = jest.fn();
jest.mock('node:child_process', () => ({
  ...jest.requireActual('node:child_process'),
  spawn: (...args: unknown[]) => spawnMock(...args),
  exec: (...args: unknown[]) => execMock(...args),
}));

// info 延迟导入被测模块（确保 mock 生效后再绑定）
import { spawnAcpProcess } from '../spawner';

// info 构造 spawn 规格
function makeSpec(): CliSpawnSpec {
  return { command: 'claude-agent-acp', args: [], env: {}, cwd: 'D:\\ws' };
}

// info 构造可控制退出事件的伪子进程
class FakeChild extends EventEmitter {
  pid = 4321;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
}

describe('spawnAcpProcess', () => {
  let fakeChild: FakeChild;
  let processKillSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    fakeChild = new FakeChild();
    spawnMock.mockImplementation(() => fakeChild);
    processKillSpy = jest.spyOn(process, 'kill').mockImplementation(() => true);
    // info exec 默认实现：立即回调成功
    execMock.mockImplementation((cmd: unknown, cb: unknown) => {
      (cb as (e: unknown) => void)(null);
      return {} as never;
    });
  });

  afterEach(() => {
    processKillSpy.mockRestore();
  });

  // info spawn 透传规格：detached + windowsHide + stdio pipe + env 合并
  it('以 detached/windowsHide/pipe 方式 spawn 并合并 env', () => {
    spawnAcpProcess({ ...makeSpec(), env: { ANTHROPIC_MODEL: 'claude-x' } }, 'win32');
    expect(spawnMock).toHaveBeenCalledWith(
      'claude-agent-acp',
      [],
      expect.objectContaining({
        cwd: 'D:\\ws',
        detached: true,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: expect.objectContaining({ ANTHROPIC_MODEL: 'claude-x' }),
      }),
    );
  });

  // info Windows：taskkill /PID /T /F 强杀整棵树
  it('win32 kill 使用 taskkill /PID x /T /F', async () => {
    const { kill } = spawnAcpProcess(makeSpec(), 'win32');
    const done = kill();
    fakeChild.emit('exit', 0);
    await done;
    expect(execMock).toHaveBeenCalledWith('taskkill /PID 4321 /T /F', expect.any(Function));
  });

  // info 非 Windows：kill(-pid) 进程组
  it('非 win32 kill 使用 process.kill(-pid, SIGTERM)', async () => {
    const { kill } = spawnAcpProcess(makeSpec(), 'linux');
    const done = kill();
    fakeChild.emit('exit', 0);
    await done;
    expect(processKillSpy).toHaveBeenCalledWith(-4321, 'SIGTERM');
  });

  // info exit 已发生时 kill 直接完成不重复杀
  it('进程已退出时 kill 不再执行强杀', async () => {
    const { kill } = spawnAcpProcess(makeSpec(), 'win32');
    fakeChild.emit('exit', 0);
    await kill();
    expect(execMock).not.toHaveBeenCalled();
    expect(processKillSpy).not.toHaveBeenCalled();
  });
});
