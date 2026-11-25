/**
 * FFmpeg 功能探测单测
 * 覆盖：版本 banner 成功、banner 缺失失败、spawn 错误、成功结果缓存
 */

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
}));

import { spawn } from 'node:child_process';
import { probeFfmpegBinary } from '../ffmpegFunctionalProbe';

const mockedSpawn = spawn as unknown as jest.Mock;

/** 临时目录 */
let tempDir = '';

/** 构造假子进程 */
const createFakeChild = (): {
  child: EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    kill: jest.Mock;
  };
} => {
  const child = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    kill: jest.Mock;
  };
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = jest.fn();
  return { child };
};

/** 让 spawn 返回指定输出与退出码的假子进程 */
const mockSpawnOutput = (output: string, code: number | null): void => {
  mockedSpawn.mockImplementation(() => {
    const { child } = createFakeChild();
    setImmediate(() => {
      if (output) {
        child.stdout.emit('data', Buffer.from(output));
      }
      child.emit('close', code);
    });
    return child;
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ffmpeg-probe-'));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('probeFfmpegBinary', () => {
  it('输出版本 banner 时通过', async () => {
    const binaryPath = path.join(tempDir, 'ffmpeg.exe');
    fs.writeFileSync(binaryPath, Buffer.from('binary'));
    mockSpawnOutput('ffmpeg version 9.0.2-full_build-shared\n', 0);

    const result = await probeFfmpegBinary(binaryPath, 'ffmpeg');
    expect(result.ok).toBe(true);
    expect(result.output).toContain('ffmpeg version');
  });

  it('缺少版本 banner 时失败', async () => {
    const binaryPath = path.join(tempDir, 'ffmpeg.exe');
    fs.writeFileSync(binaryPath, Buffer.from('binary'));
    mockSpawnOutput('not a version line\n', 0);

    const result = await probeFfmpegBinary(binaryPath, 'ffmpeg');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('未输出版本信息');
    // 失败会重试一次
    expect(mockedSpawn).toHaveBeenCalledTimes(2);
  });

  it('spawn 错误时失败', async () => {
    const binaryPath = path.join(tempDir, 'ffmpeg.exe');
    fs.writeFileSync(binaryPath, Buffer.from('binary'));
    mockedSpawn.mockImplementation(() => {
      const { child } = createFakeChild();
      setImmediate(() => {
        child.emit('error', new Error('spawn ENOENT'));
      });
      return child;
    });

    const result = await probeFfmpegBinary(binaryPath, 'ffmpeg');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('spawn ENOENT');
  });

  it('首次失败后重试成功', async () => {
    const binaryPath = path.join(tempDir, 'ffmpeg.exe');
    fs.writeFileSync(binaryPath, Buffer.from('binary'));
    let call = 0;
    mockedSpawn.mockImplementation(() => {
      call += 1;
      const { child } = createFakeChild();
      setImmediate(() => {
        if (call === 1) {
          child.emit('error', new Error('EPERM: operation not permitted'));
          return;
        }
        child.stdout.emit('data', Buffer.from('ffmpeg version 9.0.2\n'));
        child.emit('close', 0);
      });
      return child;
    });

    const result = await probeFfmpegBinary(binaryPath, 'ffmpeg');
    expect(result.ok).toBe(true);
    expect(mockedSpawn).toHaveBeenCalledTimes(2);
  });

  it('成功结果命中缓存', async () => {
    const binaryPath = path.join(tempDir, 'ffmpeg.exe');
    fs.writeFileSync(binaryPath, Buffer.from('binary'));
    mockSpawnOutput('ffmpeg version 9.0.2\n', 0);

    await probeFfmpegBinary(binaryPath, 'ffmpeg');
    await probeFfmpegBinary(binaryPath, 'ffmpeg');
    expect(mockedSpawn).toHaveBeenCalledTimes(1);
  });
});
