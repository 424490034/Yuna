import type { FfmpegRuntime } from '../../../node/ffmpegResolver';
import { detectFfmpeg } from '../ffmpegDetect';
import { createFakeFfmpegSpawner } from './helpers/fakeFfmpeg';

/** 创建运行时快照 */
const createRuntime = (ffmpegPath: string | null): FfmpegRuntime => ({
  ffmpegPath,
  ffprobePath: null,
  available: ffmpegPath !== null,
  source: ffmpegPath ? 'env' : 'none',
});

describe('FFmpeg 运行时检测', () => {
  it('解析宿主二进制版本', async () => {
    const spawner = createFakeFfmpegSpawner('6.0.1');
    const detection = await detectFfmpeg({
      spawnFn: spawner.spawnFn,
      resolveRuntime: () => createRuntime('/fake/ffmpeg'),
    });
    expect(detection).toEqual({
      available: true,
      binaryPath: '/fake/ffmpeg',
      version: '6.0.1',
    });
  });

  it('解析不到二进制时标记不可用', async () => {
    const spawner = createFakeFfmpegSpawner();
    const detection = await detectFfmpeg({
      spawnFn: spawner.spawnFn,
      resolveRuntime: () => createRuntime(null),
    });
    expect(detection).toEqual({ available: false });
  });

  it('版本探测失败仍保留可用二进制', async () => {
    const detection = await detectFfmpeg({
      spawnFn: (() => {
        throw new Error('spawn failed');
      }) as unknown as typeof import('node:child_process').spawn,
      resolveRuntime: () => createRuntime('/fake/ffmpeg'),
    });
    expect(detection).toEqual({
      available: true,
      binaryPath: '/fake/ffmpeg',
      version: undefined,
    });
  });
});
