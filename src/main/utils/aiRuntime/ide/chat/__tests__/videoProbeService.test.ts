/**
 * videoProbeService 测试 — ffprobe 边界、失败降级与取消（TDD）。
 */
import { describe, expect, it, jest } from '@jest/globals';

import { isAbortError, type VideoCommandResult, type VideoMediaDeps } from '../videoMediaDeps';
import { probeVideo } from '../videoProbeService';

/** 探测输出样例 */
const SAMPLE_PROBE = JSON.stringify({
  format: { duration: '42.0', format_name: 'matroska,webm' },
  streams: [
    { codec_type: 'video', codec_name: 'vp9', width: 1280, height: 720, avg_frame_rate: '25/1' },
  ],
});

/** 构造探测依赖替身 */
function makeDeps(options: {
  ffprobePath?: string | null;
  stdout?: string;
  exitCode?: number;
  stderr?: string;
  throwAbort?: boolean;
}) {
  const runCommand = jest.fn(
    async (): Promise<VideoCommandResult> => {
      if (options.throwAbort) {
        const error = new Error('aborted');
        error.name = 'AbortError';
        throw error;
      }
      return {
        code: options.exitCode ?? 0,
        stdout: options.stdout ?? SAMPLE_PROBE,
        stderr: options.stderr ?? '',
      };
    },
  );
  const overrides: Partial<VideoMediaDeps> = {
    resolveRuntime: () => ({
      ffmpegPath: 'C:/tools/ffmpeg.exe',
      ffprobePath: options.ffprobePath === undefined ? 'C:/tools/ffprobe.exe' : options.ffprobePath,
      available: true,
    }),
    runCommand: runCommand as unknown as VideoMediaDeps['runCommand'],
  };
  return { runCommand, overrides };
}

describe('probeVideo', () => {
  it('ffprobe 缺失时明确降级', async () => {
    const { runCommand, overrides } = makeDeps({ ffprobePath: null });
    const result = await probeVideo({ filePath: 'a.mp4' }, overrides);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('ffprobe-missing');
    expect(result.reason).toContain('ffprobe');
    expect(runCommand).not.toHaveBeenCalled();
  });

  it('探测成功返回元数据', async () => {
    const { overrides } = makeDeps({});
    const result = await probeVideo({ filePath: 'a.mp4' }, overrides);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.metadata.durationSec).toBeCloseTo(42, 3);
    expect(result.metadata.videoCodec).toBe('vp9');
    expect(result.metadata.width).toBe(1280);
  });

  it('探测命令失败返回可读原因', async () => {
    const { overrides } = makeDeps({ exitCode: 2, stderr: 'boom' });
    const result = await probeVideo({ filePath: 'a.mp4' }, overrides);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('probe-failed');
    expect(result.reason).toContain('2');
    expect(result.reason).toContain('boom');
  });

  it('输出不可解析时按探测失败降级', async () => {
    const { overrides } = makeDeps({ stdout: '{}' });
    const result = await probeVideo({ filePath: 'a.mp4' }, overrides);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('probe-failed');
    expect(result.reason).toContain('元数据');
  });

  it('取消信号触发时返回 aborted', async () => {
    const { overrides } = makeDeps({ throwAbort: true });
    const controller = new AbortController();
    controller.abort();
    const result = await probeVideo({ filePath: 'a.mp4', signal: controller.signal }, overrides);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.kind).toBe('aborted');
  });
});

describe('isAbortError', () => {
  it('识别 AbortError 与 ABORT_ERR', () => {
    const abort = new Error('x');
    abort.name = 'AbortError';
    expect(isAbortError(abort)).toBe(true);
    const coded = new Error('y') as Error & { code: string };
    coded.code = 'ABORT_ERR';
    expect(isAbortError(coded)).toBe(true);
    expect(isAbortError(new Error('z'))).toBe(false);
  });
});
