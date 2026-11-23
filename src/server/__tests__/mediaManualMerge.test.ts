/**
 * @jest-environment node
 */
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assembleSegments } from '../../main/utils/mediaDownload/segmentAssembler';
import type { MediaServiceDeps } from '../core/media';
import type { MediaMergeRunnerParams } from '../../main/utils/mediaDownload/manualMerge';
import { FakeEngine, createMediaHarness, Gate } from './helpers/mediaHarness';

/**
 * 写入分片文件
 * @param dir 目录
 * @param name 文件名
 * @param content 内容
 */
const writeSegment = async (
  dir: string,
  name: string,
  content: string,
): Promise<void> => {
  await writeFile(join(dir, name), content);
};

describe('Headless 媒体手动合并', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'yuna-media-merge-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  /**
   * 创建已完成媒体任务
   * @param mergeRunner 可选合并执行器
   * @returns 服务与任务
   */
  const createCompletedTask = async (
    mergeRunner?: MediaServiceDeps['mergeRunner'],
  ) => {
    const harness = createMediaHarness(
      root,
      mergeRunner ? { mergeRunner } : {},
    );
    const task = await harness.service.create({
      url: 'https://cdn.example.com/movie.m3u8',
      dir: root,
    });
    const done = await harness.service.waitForCompletion(task.id);
    if (!done || done.status !== 'completed') {
      throw new Error('测试任务未完成');
    }
    return { service: harness.service, task: done };
  };

  it('按顺序合并分片并校验输出大小', async () => {
    const { service, task } = await createCompletedTask();
    await writeSegment(root, 's1.ts', 'alpha');
    await writeSegment(root, 's2.ts', 'beta');
    const segments = await service.listMergeSegments(task.id);
    expect(segments.map((item) => item.name)).toEqual(['s1.ts', 's2.ts']);

    const result = await service.mergeSegments(task.id, {
      segments: ['s2.ts', 's1.ts'],
    });
    expect(result.segmentCount).toBe(2);
    expect(result.inputBytes).toBe(9);
    expect(result.outputBytes).toBe(9);
    expect(result.filename).toBe('movie-merged.ts');
    expect(await fs.readFile(result.outputPath, 'utf8')).toBe('betaalpha');
  });

  it('缺少分片时给出明确错误', async () => {
    const { service, task } = await createCompletedTask();
    await expect(
      service.mergeSegments(task.id, { segments: ['missing.ts'] }),
    ).rejects.toMatchObject({ code: 'MEDIA_MERGE_SEGMENT_MISSING' });
  });

  it('拒绝超出任务目录的分片路径', async () => {
    const { service, task } = await createCompletedTask();
    const outside = join(root, '..', 'outside-merge.ts');
    await writeFile(outside, 'outside');
    await expect(
      service.mergeSegments(task.id, { segments: [outside] }),
    ).rejects.toMatchObject({ code: 'MEDIA_MERGE_PATH_ESCAPE' });
    await rm(outside, { force: true });
  });

  it('输出冲突时自动改名且不覆盖已有文件', async () => {
    const { service, task } = await createCompletedTask();
    await writeSegment(root, 's1.ts', 'one');
    await writeSegment(root, 's2.ts', 'two');
    await writeSegment(root, 'movie-merged.ts', 'keep');

    const result = await service.mergeSegments(task.id, {
      segments: ['s1.ts', 's2.ts'],
    });
    expect(result.filename).toBe('movie-merged (1).ts');
    expect(await fs.readFile(join(root, 'movie-merged.ts'), 'utf8')).toBe(
      'keep',
    );
    expect(await fs.readFile(result.outputPath, 'utf8')).toBe('onetwo');
  });

  it('任务写入中拒绝列分片与手动合并', async () => {
    const gate = new Gate();
    const engine = new FakeEngine();
    engine.gate = gate;
    const harness = createMediaHarness(root, { engine });
    const task = await harness.service.create({
      url: 'https://cdn.example.com/movie.m3u8',
      dir: root,
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    await expect(
      harness.service.listMergeSegments(task.id),
    ).rejects.toMatchObject({ code: 'MEDIA_MERGE_ACTIVE' });
    await expect(
      harness.service.mergeSegments(task.id, { segments: ['s1.ts'] }),
    ).rejects.toMatchObject({ code: 'MEDIA_MERGE_ACTIVE' });
    gate.open();
    await harness.service.waitForCompletion(task.id);
  });

  it('同一分片的不同路径写法拒绝重复拼接', async () => {
    const { service, task } = await createCompletedTask();
    await writeSegment(root, 's1.ts', 'one');
    await expect(
      service.mergeSegments(task.id, { segments: ['s1.ts', './s1.ts'] }),
    ).rejects.toMatchObject({ code: 'MEDIA_MERGE_DUPLICATE' });
  });

  it('拒绝与分片容器不一致的输出扩展名', async () => {
    const { service, task } = await createCompletedTask();
    await writeSegment(root, 's1.ts', 'safe');
    await expect(
      service.mergeSegments(task.id, {
        segments: ['s1.ts'],
        filename: 'unsafe.mp4',
      }),
    ).rejects.toMatchObject({ code: 'MEDIA_MERGE_UNSUPPORTED' });
  });

  it('并发合并同一输出名不会覆盖或误删', async () => {
    const { service, task } = await createCompletedTask();
    await writeSegment(root, 's1.ts', 'one');
    await writeSegment(root, 's2.ts', 'two');

    const [first, second] = await Promise.all([
      service.mergeSegments(task.id, { segments: ['s1.ts', 's2.ts'] }),
      service.mergeSegments(task.id, { segments: ['s1.ts', 's2.ts'] }),
    ]);

    expect(new Set([first.filename, second.filename]).size).toBe(2);
    expect(await fs.readFile(first.outputPath, 'utf8')).toBe('onetwo');
    expect(await fs.readFile(second.outputPath, 'utf8')).toBe('onetwo');
  });

  it('合并失败后清理输出并可重试成功', async () => {
    let attempts = 0;
    const { service, task } = await createCompletedTask(async (params: MediaMergeRunnerParams) => {
      attempts += 1;
      if (attempts === 1) {
        await fs.writeFile(params.outputPath, 'broken');
        throw new Error('模拟合并失败');
      }
      await assembleSegments({
        outputPath: params.outputPath,
        partPaths: params.inputPaths,
      });
    });
    await writeSegment(root, 's1.ts', 'first');
    await writeSegment(root, 's2.ts', 'second');

    await expect(
      service.mergeSegments(task.id, { segments: ['s1.ts', 's2.ts'] }),
    ).rejects.toMatchObject({ code: 'MEDIA_MERGE_FAILED' });
    expect(existsSync(join(root, 'movie-merged.ts'))).toBe(false);

    const result = await service.mergeSegments(task.id, {
      segments: ['s1.ts', 's2.ts'],
    });
    expect(attempts).toBe(2);
    expect(await fs.readFile(result.outputPath, 'utf8')).toBe('firstsecond');
  });
});
