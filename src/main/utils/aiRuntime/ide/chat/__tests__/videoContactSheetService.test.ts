/**
 * videoContactSheetService 测试 — 有界抽帧、拼接布局、降级与清理（TDD）。
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { buildVideoContactSheet } from '../videoContactSheetService';
import type { VideoCommandResult, VideoMediaDeps } from '../videoMediaDeps';

/** 探测输出样例 */
const PROBE_STDOUT = JSON.stringify({
  format: { duration: '60.0', format_name: 'mov,mp4' },
  streams: [
    { codec_type: 'video', codec_name: 'h264', width: 1280, height: 720, avg_frame_rate: '30/1' },
  ],
});

/** 依赖替身可调参数 */
interface MakeDepsOptions {
  available?: boolean;
  ffmpegPath?: string | null;
  ffprobePath?: string | null;
  probeExitCode?: number;
  probeStdout?: string;
  failThumbIndexes?: number[];
  tileExitCode?: number;
  pngBytes?: number;
  abortOnThumbIndex?: number;
  controller?: AbortController;
}

/** 构造联系表依赖替身，按参数类型模拟探测、抽帧与拼接 */
function makeDeps(options: MakeDepsOptions = {}) {
  const tempRoot = path.join(os.tmpdir(), `yuna-video-sheet-test-${process.pid}-${Date.now()}`);
  const removed: string[] = [];
  const readFiles: string[] = [];
  const created: string[] = [];
  const failThumbIndexes = new Set(options.failThumbIndexes ?? []);
  const runCommand = jest.fn(
    async (
      _binary: string,
      args: string[],
      _signal?: AbortSignal,
    ): Promise<VideoCommandResult> => {
      if (args.includes('-show_entries')) {
        return {
          code: options.probeExitCode ?? 0,
          stdout: options.probeStdout ?? PROBE_STDOUT,
          stderr: options.probeExitCode ? 'probe failed' : '',
        };
      }
      const outputPath = args[args.length - 1] ?? '';
      if (args.includes('-filter_complex')) {
        if (options.tileExitCode !== undefined && options.tileExitCode !== 0) {
          return { code: options.tileExitCode, stdout: '', stderr: 'tile failed' };
        }
        await fs.writeFile(outputPath, Buffer.alloc(options.pngBytes ?? 2048, 0x42));
        return { code: 0, stdout: '', stderr: '' };
      }
      const match = /thumb-(\d+)\.png$/.exec(outputPath);
      const index = match ? Number(match[1]) : -1;
      if (options.abortOnThumbIndex === index) {
        options.controller?.abort();
      }
      if (failThumbIndexes.has(index)) {
        return { code: 1, stdout: '', stderr: 'thumb failed' };
      }
      await fs.writeFile(outputPath, Buffer.alloc(64, 0x41));
      return { code: 0, stdout: '', stderr: '' };
    },
  );
  const overrides: Partial<VideoMediaDeps> = {
    resolveRuntime: () => ({
      ffmpegPath:
        options.ffmpegPath === undefined ? 'C:/tools/ffmpeg.exe' : options.ffmpegPath,
      ffprobePath:
        options.ffprobePath === undefined ? 'C:/tools/ffprobe.exe' : options.ffprobePath,
      available: options.available ?? true,
    }),
    runCommand: runCommand as unknown as VideoMediaDeps['runCommand'],
    makeTempDir: async () => {
      await fs.mkdir(tempRoot, { recursive: true });
      created.push(tempRoot);
      return tempRoot;
    },
    removeTempDir: async (dir: string) => {
      removed.push(dir);
      await fs.rm(dir, { recursive: true, force: true });
    },
    readFile: async (file: string) => {
      readFiles.push(file);
      return fs.readFile(file);
    },
    statSize: async (file: string) => {
      try {
        const stat = await fs.stat(file);
        return stat.isFile() ? stat.size : null;
      } catch {
        return null;
      }
    },
  };
  return { tempRoot, removed, readFiles, created, runCommand, overrides };
}

/** 取出抽帧命令（排除探测与拼接） */
function extractCalls(runCommand: { mock: { calls: unknown[][] } }): string[][] {
  return runCommand.mock.calls
    .map((call) => call[1] as string[])
    .filter((args) => !args.includes('-show_entries') && !args.includes('-filter_complex'));
}

describe('buildVideoContactSheet', () => {
  it('ffmpeg 缺失时明确降级且不创建临时目录', async () => {
    const fixture = makeDeps({ available: false, ffmpegPath: null });
    const result = await buildVideoContactSheet({ filePath: 'clip.mp4' }, fixture.overrides);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('ffmpeg-missing');
    expect(result.reason).toContain('ffmpeg');
    expect(fixture.created).toHaveLength(0);
    expect(fixture.runCommand).not.toHaveBeenCalled();
  });

  it('ffprobe 缺失时明确降级', async () => {
    const fixture = makeDeps({ ffprobePath: null });
    const result = await buildVideoContactSheet({ filePath: 'clip.mp4' }, fixture.overrides);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('ffprobe-missing');
    expect(fixture.created).toHaveLength(0);
  });

  it('成功生成联系表并清理临时目录', async () => {
    const fixture = makeDeps();
    const result = await buildVideoContactSheet(
      { filePath: 'C:/videos/clip.mp4', thumbs: 6, cols: 3 },
      fixture.overrides,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.thumbs).toBe(6);
    expect(result.cols).toBe(3);
    expect(result.rows).toBe(2);
    expect(result.mimeType).toBe('image/png');
    expect(result.png.length).toBe(2048);
    expect(result.metadata.durationSec).toBeCloseTo(60, 3);
    expect(fixture.removed).toEqual([fixture.tempRoot]);
    expect(fixture.runCommand).toHaveBeenCalledTimes(8);
  });

  it('抽帧按需定位且只读取最终拼图，不整读源视频', async () => {
    const fixture = makeDeps();
    const result = await buildVideoContactSheet({ filePath: 'C:/videos/clip.mp4' }, fixture.overrides);
    expect(result.ok).toBe(true);
    const thumbs = extractCalls(fixture.runCommand);
    expect(thumbs).toHaveLength(6);
    for (const args of thumbs) {
      expect(args.indexOf('-ss')).toBeGreaterThanOrEqual(0);
      expect(args.indexOf('-ss')).toBeLessThan(args.indexOf('-i'));
    }
    expect(fixture.readFiles).toHaveLength(1);
    expect(path.basename(fixture.readFiles[0])).toBe('sheet.png');
    expect(fixture.readFiles).not.toContain('C:/videos/clip.mp4');
  });

  it('帧数与列数超限时收敛到上限', async () => {
    const fixture = makeDeps();
    const result = await buildVideoContactSheet(
      { filePath: 'clip.mp4', thumbs: 999, cols: 999 },
      fixture.overrides,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.thumbs).toBe(12);
    expect(result.cols).toBe(6);
    expect(extractCalls(fixture.runCommand)).toHaveLength(12);
  });

  it('部分时间点无帧时使用可用帧并按实际列数拼接', async () => {
    const fixture = makeDeps({ failThumbIndexes: [4, 5] });
    const result = await buildVideoContactSheet(
      { filePath: 'clip.mp4', thumbs: 6, cols: 3 },
      fixture.overrides,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.thumbs).toBe(4);
    expect(result.cols).toBe(3);
    expect(result.rows).toBe(2);
    const tileCall = fixture.runCommand.mock.calls
      .map((call) => call[1] as string[])
      .find((args) => args.includes('-filter_complex'));
    expect(tileCall).toBeDefined();
    expect(tileCall?.join(' ')).toContain('tile=3x2');
    expect(fixture.removed).toEqual([fixture.tempRoot]);
  });

  it('全部时间点无帧时降级为 no-frames 并清理', async () => {
    const fixture = makeDeps({ failThumbIndexes: [0, 1, 2, 3, 4, 5] });
    const result = await buildVideoContactSheet({ filePath: 'clip.mp4' }, fixture.overrides);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('no-frames');
    expect(result.reason).toContain('预览帧');
    expect(fixture.removed).toEqual([fixture.tempRoot]);
  });

  it('拼接失败时降级为 tile-failed 并清理', async () => {
    const fixture = makeDeps({ tileExitCode: 1 });
    const result = await buildVideoContactSheet({ filePath: 'clip.mp4' }, fixture.overrides);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('tile-failed');
    expect(result.reason).toContain('tile failed');
    expect(fixture.removed).toEqual([fixture.tempRoot]);
  });

  it('抽帧途中取消时返回 aborted 并清理', async () => {
    const controller = new AbortController();
    const fixture = makeDeps({ abortOnThumbIndex: 0, controller });
    const result = await buildVideoContactSheet(
      { filePath: 'clip.mp4', signal: controller.signal },
      fixture.overrides,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('aborted');
    expect(fixture.removed).toEqual([fixture.tempRoot]);
  });
});

describe('buildVideoContactSheet 真实视频（默认跳过）', () => {
  it.skip('大视频有界抽帧（需真实 ffmpeg 与本地样本）', async () => {
    // 方法：准备一段 >=2 分钟的本地 mp4，按 thumbs=999 调用 buildVideoContactSheet，
    // 断言 thumbs <= 12、png 非空，并确认系统临时目录无 yuna-video-sheet- 残留。
    const sample = path.join(os.tmpdir(), 'large-sample.mp4');
    const result = await buildVideoContactSheet({ filePath: sample, thumbs: 999 });
    expect(result.ok).toBe(true);
  });
});
