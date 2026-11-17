/**
 * heifDecodeService 测试 — 外部解码边界、版本降级与有界输出（TDD，AG4）。
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  decodeHeifStillToJpeg,
  type HeifDecodeDeps,
  type HeifCommandResult,
} from '../heifDecodeService';

/** 构造注入依赖；runCommand 默认按输出体积写文件 */
function makeDeps(options: {
  runtime?: { ffmpegPath: string | null; available: boolean };
  release?: { major: number; minor: number } | null;
  outputs?: number[];
  exitCode?: number;
}) {
  const outputs = options.outputs ?? [1024];
  const removed: string[] = [];
  const runCommand = jest.fn(async (_binary: string, args: string[]): Promise<HeifCommandResult> => {
    const outputPath = args[args.length - 1] ?? '';
    const size = outputs.shift() ?? 1024;
    await fs.writeFile(outputPath, Buffer.alloc(size, 0x41));
    return {
      code: options.exitCode ?? 0,
      stdout: '',
      stderr: options.exitCode ? 'decode failed' : '',
    };
  });
  const tempRoot = path.join(os.tmpdir(), `yuna-heif-test-${process.pid}-${Date.now()}`);
  return {
    tempRoot,
    removed,
    runCommand,
    deps: {
      resolveRuntime: () => options.runtime ?? { ffmpegPath: 'C:/tools/ffmpeg.exe', available: true },
      probeRelease: async () => (options.release === undefined ? { major: 8, minor: 1 } : options.release),
      runCommand: runCommand as unknown as HeifDecodeDeps['runCommand'],
      makeTempDir: async () => {
        await fs.mkdir(tempRoot, { recursive: true });
        return tempRoot;
      },
      removeTempDir: async (dir: string) => {
        removed.push(dir);
        await fs.rm(dir, { recursive: true, force: true });
      },
      readFile: (file: string) => fs.readFile(file),
    },
  };
}

describe('decodeHeifStillToJpeg', () => {
  it('ffmpeg 缺失时给出可操作降级提示', async () => {
    const { deps } = makeDeps({
      runtime: { ffmpegPath: null, available: false },
    });
    const result = await decodeHeifStillToJpeg({ filePath: 'a.heic', maxBytes: 4096 }, deps);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('ffmpeg-missing');
    expect(result.message).toContain('ffmpeg');
    expect(result.message).toContain('转换');
  });

  it('ffmpeg 版本过旧时提示升级', async () => {
    const { deps } = makeDeps({ release: { major: 6, minor: 1 } });
    const result = await decodeHeifStillToJpeg({ filePath: 'a.heic', maxBytes: 4096 }, deps);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('ffmpeg-outdated');
    expect(result.message).toContain('6.1');
    expect(result.message).toContain('8.1');
  });

  it('首个质量档达标即返回并清理临时目录', async () => {
    const fixture = makeDeps({ outputs: [2048] });
    const result = await decodeHeifStillToJpeg(
      { filePath: 'a.heic', maxBytes: 4096 },
      fixture.deps,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.jpeg.length).toBe(2048);
    expect(result.quality).toBe(3);
    expect(fixture.runCommand).toHaveBeenCalledTimes(1);
    expect(fixture.removed).toEqual([fixture.tempRoot]);
  });

  it('首个质量档超限时降一档并返回', async () => {
    const fixture = makeDeps({ outputs: [8192, 2048] });
    const result = await decodeHeifStillToJpeg(
      { filePath: 'a.heic', maxBytes: 4096 },
      fixture.deps,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.quality).toBe(12);
    expect(fixture.runCommand).toHaveBeenCalledTimes(2);
  });

  it('两档均超限时返回有界错误', async () => {
    const fixture = makeDeps({ outputs: [8192, 16384] });
    const result = await decodeHeifStillToJpeg(
      { filePath: 'a.heic', maxBytes: 4096 },
      fixture.deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('too-large');
    expect(result.message).toContain('4096');
  });

  it('解码命令失败时返回明确错误并在清理后退出', async () => {
    const fixture = makeDeps({ exitCode: 1 });
    const result = await decodeHeifStillToJpeg(
      { filePath: 'a.heic', maxBytes: 4096 },
      fixture.deps,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('decode-failed');
    expect(result.message).toContain('decode failed');
    expect(fixture.removed).toEqual([fixture.tempRoot]);
  });
});
