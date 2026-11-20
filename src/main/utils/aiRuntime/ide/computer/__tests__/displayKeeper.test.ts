/**
 * @jest-environment node
 */
// info 显示常亮提供者用例：平台映射、启动命令与释放指令，未接入平台明确不可用

import { createDisplayKeeper, type SpawnDisplayProcess } from '../displayKeeper';
import type { ChildProcess } from 'node:child_process';

/** 假子进程记录 */
interface FakeChildLog {
  file: string;
  args: string[];
  writes: string[];
  ended: boolean;
  killed: boolean;
}

/** 构造假子进程工厂 */
function fakeSpawn(log: FakeChildLog): SpawnDisplayProcess {
  return (file, args) => {
    log.file = file;
    log.args = args;
    const child = {
      pid: 6123,
      stdin: {
        on: () => undefined,
        write: (chunk: string) => {
          log.writes.push(chunk);
          return true;
        },
        end: () => {
          log.ended = true;
        },
      },
      stdout: { on: () => undefined },
      stderr: { on: () => undefined },
      once: () => undefined,
      kill: () => {
        log.killed = true;
        return true;
      },
    };
    return child as unknown as ChildProcess;
  };
}

/** 空日志 */
function emptyLog(): FakeChildLog {
  return { file: '', args: [], writes: [], ended: false, killed: false };
}

describe('createDisplayKeeper', () => {
  it('Windows 使用 PowerShell 保持显示常亮', () => {
    const log = emptyLog();
    const keeper = createDisplayKeeper({ platform: 'win32', spawn: fakeSpawn(log) });
    expect(keeper.kind).toBe('windows');
    const hold = keeper.start();
    expect(hold).not.toBeNull();
    expect(log.file).toBe('powershell.exe');
    expect(log.args.join(' ')).toContain('-EncodedCommand');

    hold?.stop();
    expect(log.writes).toContain('release\n');
    expect(log.ended).toBe(true);
    expect(keeper.pid()).toBeUndefined();
  });

  it('macOS 使用 caffeinate 保持显示常亮', () => {
    const log = emptyLog();
    const keeper = createDisplayKeeper({ platform: 'darwin', spawn: fakeSpawn(log) });
    expect(keeper.kind).toBe('macos');
    const hold = keeper.start();
    expect(hold).not.toBeNull();
    expect(log.file).toBe('caffeinate');
    expect(log.args).toEqual(['-d']);
    expect(keeper.pid()).toBe(6123);

    hold?.stop();
    expect(log.ended).toBe(true);
  });

  it('Linux 与未知平台明确不可用且不启动进程', () => {
    const log = emptyLog();
    const keeper = createDisplayKeeper({ platform: 'linux', spawn: fakeSpawn(log) });
    expect(keeper.kind).toBe('unsupported');
    expect(keeper.reason).toContain('linux');
    expect(keeper.start()).toBeNull();
    expect(log.file).toBe('');
  });

  it('进程启动抛错时如实返回不可用', () => {
    const keeper = createDisplayKeeper({
      platform: 'win32',
      spawn: () => {
        throw new Error('spawn failed');
      },
    });
    expect(keeper.start()).toBeNull();
  });
});
