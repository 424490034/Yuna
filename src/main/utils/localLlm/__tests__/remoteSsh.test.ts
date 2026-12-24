/**
 * 租用实例 ssh 通道测试：参数校验、脚本框架、错误分类与路线重试。
 * @jest-environment node
 */
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import {
  buildSshArgs,
  describeSshFailure,
  frameScript,
  shq,
  SshRunner,
} from '../remoteSsh';
import type { RentalDirectory, RentalInfo } from '../../../../shared/localLlm/remoteSshTypes';

// 构造实例信息
function rental(routes: RentalInfo['routes'], running = true): RentalInfo {
  return { rentalId: 5, label: 'inst 5', running, routes };
}

// 目录替身
function directory(info: RentalInfo | null): RentalDirectory & { notes: string[] } {
  const notes: string[] = [];
  return {
    notes,
    info: () => info,
    note: (_id, message) => notes.push(message),
  };
}

// 假子进程：记录写过的数据并按脚本回应
function fakeChild(onStdinEnd: (child: FakeChild) => void) {
  const child = new EventEmitter() as unknown as FakeChild;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.stdin = Object.assign(new EventEmitter(), {
    end: (data: string) => {
      child.written = data;
      setImmediate(() => onStdinEnd(child));
    },
    write: () => true,
  });
  child.kill = () => true;
  return child;
}

interface FakeChild extends EventEmitter {
  stdout: EventEmitter;
  stderr: EventEmitter;
  stdin: EventEmitter & { end: (data: string) => void; write: (d: string) => boolean };
  kill: () => boolean;
  written?: string;
}

describe('remoteSsh', () => {
  it('shq 与脚本框架', () => {
    expect(shq("a'b")).toBe(`'a'\\''b'`);
    expect(shq(42)).toBe("'42'");
    expect(() => shq('a\0b')).toThrow(/NUL/);
    const framed = frameScript('echo hi');
    expect(framed.startsWith('__rz_main() {')).toBe(true);
    expect(framed.endsWith('__rz_main; exit $?\n')).toBe(true);
  });

  it('buildSshArgs 校验主机端口并带上关键选项', () => {
    const args = buildSshArgs({
      route: { route: 'direct', host: '1.2.3.4', port: 22 },
      knownHostsFile: '/tmp/kh',
      command: 'bash -s',
    });
    expect(args).toContain('-p');
    expect(args).toContain('BatchMode=yes');
    expect(args).toContain('root@1.2.3.4');
    expect(args[args.length - 1]).toBe('bash -s');
    expect(() =>
      buildSshArgs({ route: { route: 'd', host: 'bad host; rm', port: 22 }, knownHostsFile: 'k' }),
    ).toThrow(/host name/);
    expect(() =>
      buildSshArgs({ route: { route: 'd', host: 'h', port: 99999 }, knownHostsFile: 'k' }),
    ).toThrow(/not valid/);
  });

  it('describeSshFailure 分类', () => {
    expect(describeSshFailure('Host key verification failed.', 'x').kind).toBe('hostkey');
    expect(describeSshFailure('root@h: Permission denied (publickey).', 'x').kind).toBe('auth');
    expect(describeSshFailure('ssh: connect to host h port 22: Connection refused', 'x').kind).toBe(
      'unreachable',
    );
    expect(describeSshFailure('odd noise', 'x').kind).toBe('transport');
  });

  it('run 首路线不可达时改走次路线并记录备注', async () => {
    const dir = directory(
      rental([
        { route: 'direct', host: 'a.example', port: 22 },
        { route: 'proxy', host: 'b.example', port: 2222 },
      ]),
    );
    let n = 0;
    const runner = new SshRunner({
      directory: dir,
      knownHostsDir: '/tmp/kh',
      sshPath: () => 'ssh',
      spawn: (_exe, args) => {
        n += 1;
        const first = args.includes('root@a.example');
        return fakeChild((child) => {
          if (first) {
            child.stderr.emit('data', 'ssh: connect to host a.example port 22: Connection refused');
            child.emit('close', 255);
          } else {
            child.stdout.emit('data', 'ok');
            child.emit('close', 0);
          }
        }) as unknown as ChildProcess;
      },
    });
    const result = await runner.run(5, 'echo hi', { timeoutMs: 0 });
    expect(result.stdout).toBe('ok');
    expect(n).toBe(2);
    expect(dir.notes[0]).toContain('ssh via direct failed');
    expect(runner.currentRoute(5)).toBe('proxy|b.example|2222');
  });

  it('未运行的实例直接报 not-running', async () => {
    const dir = directory(rental([{ route: 'direct', host: 'a', port: 22 }], false));
    const runner = new SshRunner({ directory: dir, knownHostsDir: '/tmp', sshPath: () => 'ssh' });
    await expect(runner.run(5, 'x')).rejects.toThrow(/not running/i);
  });

  it('支持流式 stdin：脚本先发、数据随后', async () => {
    const dir = directory(rental([{ route: 'direct', host: 'h', port: 22 }]));
    const writes: string[] = [];
    const runner = new SshRunner({
      directory: dir,
      knownHostsDir: '/tmp',
      sshPath: () => 'ssh',
      spawn: () => {
        const child = fakeChild((c) => {
          c.stdout.emit('data', 'ok');
          c.emit('close', 0);
        });
        const originalWrite = child.stdin.write;
        child.stdin.write = (data: string) => {
          writes.push(data);
          return originalWrite === undefined ? true : true;
        };
        return child as unknown as ChildProcess;
      },
    });
    const source = {
      pipe: (dest: { write: (c: Uint8Array) => unknown }) => {
        dest.write(new Uint8Array([1, 2, 3]));
        (dest as unknown as { end?: () => void }).end?.();
        return dest;
      },
      on: () => source,
    };
    const result = await runner.run(5, 'cat > f', { stdin: source, timeoutMs: 0 });
    expect(result.stdout).toBe('ok');
    expect(writes[0].startsWith('__rz_main()')).toBe(true);
  });
});
