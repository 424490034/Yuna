// info terminal-delegate 测试：创建/输出累积/字节截断/等待退出（多等待者）/强杀 signaled/释放/未知 id

import { TerminalDelegate, TerminalDelegateError } from '../terminal-delegate';
import type { TerminalExit, TerminalProcess } from '../terminal-delegate';

// info 可控的假终端进程
function makeFakeProc() {
  const proc = {
    onOutput: (_chunk: string) => undefined,
    onExit: (_exit: TerminalExit) => undefined,
    kill: () => {
      proc.killed = true;
    },
    killed: false,
    emitOutput: (chunk: string) => proc.onOutput(chunk),
    emitExit: (exit: TerminalExit) => proc.onExit(exit),
  };
  return proc as TerminalProcess & {
    emitOutput: (chunk: string) => void;
    emitExit: (exit: TerminalExit) => void;
    killed: boolean;
  };
}

describe('TerminalDelegate', () => {
  it('创建终端并累积输出', () => {
    const proc = makeFakeProc();
    const delegate = new TerminalDelegate({ spawn: () => proc });
    const id = delegate.create({ command: 'echo', args: ['hi'] });
    proc.emitOutput('hel');
    proc.emitOutput('lo');
    const snap = delegate.output(id);
    expect(snap.output).toBe('hello');
    expect(snap.truncated).toBe(false);
    expect(snap.exitStatus).toBeUndefined();
  });

  it('等待退出返回退出状态（含 signaled），已退出后取 exitStatus', async () => {
    const proc = makeFakeProc();
    const delegate = new TerminalDelegate({ spawn: () => proc });
    const id = delegate.create({ command: 'x' });
    const waiting = delegate.wait(id);
    proc.emitExit({ exitCode: 0, signaled: false });
    await expect(waiting).resolves.toEqual({ exitCode: 0, signaled: false });
    expect(delegate.output(id).exitStatus).toEqual({ exitCode: 0, signaled: false });
  });

  it('kill 标记 signaled 并调用底层进程', async () => {
    const proc = makeFakeProc();
    const delegate = new TerminalDelegate({ spawn: () => proc });
    const id = delegate.create({ command: 'x' });
    const waiting = delegate.wait(id);
    delegate.kill(id);
    expect(proc.killed).toBe(true);
    proc.emitExit({ exitCode: null, signaled: false });
    await expect(waiting).resolves.toEqual({ exitCode: null, signaled: true });
  });

  it('多等待者同时解析', async () => {
    const proc = makeFakeProc();
    const delegate = new TerminalDelegate({ spawn: () => proc });
    const id = delegate.create({ command: 'x' });
    const a = delegate.wait(id);
    const b = delegate.wait(id);
    proc.emitExit({ exitCode: 1, signaled: false });
    await expect(Promise.all([a, b])).resolves.toEqual([
      { exitCode: 1, signaled: false },
      { exitCode: 1, signaled: false },
    ]);
  });

  it('输出按字节上限从前截断（字符边界）', () => {
    const proc = makeFakeProc();
    const delegate = new TerminalDelegate({ spawn: () => proc });
    const id = delegate.create({ command: 'x', outputByteLimit: 4 });
    proc.emitOutput('AAAA');
    proc.emitOutput('BBBB');
    const snap = delegate.output(id);
    expect(snap.output).toBe('BBBB');
    expect(snap.truncated).toBe(true);
  });

  it('终端 id 跨实例唯一（全局递增）', () => {
    const a = new TerminalDelegate({ spawn: () => makeFakeProc() }).create({ command: 'x' });
    const b = new TerminalDelegate({ spawn: () => makeFakeProc() }).create({ command: 'x' });
    expect(a).not.toBe(b);
  });

  it('release 后为未知 id', () => {
    const proc = makeFakeProc();
    const delegate = new TerminalDelegate({ spawn: () => proc });
    const id = delegate.create({ command: 'x' });
    delegate.release(id);
    expect(() => delegate.output(id)).toThrow(TerminalDelegateError);
  });

  it('未知 id 抛 not_found', () => {
    const delegate = new TerminalDelegate({ spawn: () => makeFakeProc() });
    try {
      delegate.output('nope');
      throw new Error('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(TerminalDelegateError);
      expect((err as TerminalDelegateError).code).toBe('not_found');
    }
  });
});
