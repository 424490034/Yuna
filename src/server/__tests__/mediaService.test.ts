/**
 * @jest-environment node
 */
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildHeadlessMergeArgs,
  resolveHeadlessFfmpegPath,
} from '../core/media';
import {
  FakeEngine,
  Gate,
  createMediaHarness,
  createSummary,
} from './helpers/mediaHarness';

describe('Headless 媒体服务', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'yuna-media-service-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('创建任务并完成后生成输出文件', async () => {
    const harness = createMediaHarness(root);
    const task = await harness.service.create({
      url: 'https://cdn.example.com/movie.m3u8',
      dir: root,
    });
    expect(task.filename).toBe('movie.mp4');
    const done = await harness.service.waitForCompletion(task.id);
    expect(done?.status).toBe('completed');
    expect(done?.progress).toBe(100);
    expect(existsSync(done?.outputPath ?? '')).toBe(true);
    expect(harness.runner.run).toHaveBeenCalled();
  });

  it('拒绝重复任务', async () => {
    const engine = new FakeEngine();
    engine.gate = new Gate();
    const harness = createMediaHarness(root, { engine });
    const first = await harness.service.create({
      url: 'https://cdn.example.com/movie.m3u8',
      dir: root,
    });
    await expect(
      harness.service.create({
        url: 'https://cdn.example.com/movie.m3u8',
        dir: root,
      }),
    ).rejects.toMatchObject({ code: 'MEDIA_DUPLICATE' });
    engine.gate.open();
    await harness.service.waitForCompletion(first.id);
  });

  it('拒绝私网地址与 DRM 资源', async () => {
    const harness = createMediaHarness(root, {
      probeManifest: async (url: string) => createSummary(url, true),
    });
    await expect(
      harness.service.create({ url: 'http://127.0.0.1/a.m3u8', dir: root }),
    ).rejects.toMatchObject({ code: 'MEDIA_PRIVATE_HOST' });
    await expect(
      harness.service.create({
        url: 'https://cdn.example.com/a.m3u8',
        dir: root,
      }),
    ).rejects.toMatchObject({ code: 'MEDIA_DRM_PROTECTED' });
  });

  it('分片失败后按次数重试', async () => {
    const engine = new FakeEngine();
    engine.failUrl = 's1.ts';
    engine.failures = 2;
    const harness = createMediaHarness(root, { engine });
    const task = await harness.service.create({
      url: 'https://cdn.example.com/movie.m3u8',
      dir: root,
    });
    const done = await harness.service.waitForCompletion(task.id);
    expect(done?.status).toBe('completed');
    expect(engine.calls.get('https://cdn.example.com/s1.ts')).toBe(3);
    expect(engine.calls.get('https://cdn.example.com/s2.ts')).toBe(1);
  });

  it('FFmpeg 缺失时明确报错', async () => {
    const harness = createMediaHarness(root, { ffmpegPath: null });
    expect(harness.service.ffmpegStatus().available).toBe(false);
    await expect(
      harness.service.create({
        url: 'https://cdn.example.com/movie.m3u8',
        dir: root,
      }),
    ).rejects.toMatchObject({ code: 'MEDIA_FFMPEG_MISSING' });
  });

  it('按 YUNA_FFMPEG_PATH 解析 FFmpeg', async () => {
    const binary = join(root, 'ffmpeg.exe');
    await fs.writeFile(binary, '');
    const result = resolveHeadlessFfmpegPath({
      env: { YUNA_FFMPEG_PATH: binary },
      platform: process.platform,
    });
    expect(result).toEqual({ path: binary, source: 'env' });
  });

  it('生成单轨与双轨合并参数', () => {
    const single = buildHeadlessMergeArgs({
      trackPaths: ['/tmp/video.ts'],
      outputPath: '/tmp/out.mp4',
      kind: 'hls',
    });
    expect(single.filter((item) => item === '-i')).toHaveLength(1);
    expect(single).toContain('aac_adtstoasc');
    const merged = buildHeadlessMergeArgs({
      trackPaths: ['/tmp/video.mp4', '/tmp/audio.m4a'],
      outputPath: '/tmp/out.mp4',
    });
    expect(merged.filter((item) => item === '-i')).toHaveLength(2);
    expect(merged).toContain('0:v:0');
    expect(merged).toContain('1:a:0');
  });
});
