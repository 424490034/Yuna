/**
 * TTS 合成缓存：键稳定性、命中、占用与容量淘汰
 * @jest-environment node
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildTtsCacheKey,
  clearTtsCache,
  findTtsCache,
  getTtsCacheUsage,
  pruneTtsCache,
  storeTtsCache,
} from '../ttsCache';

/** 创建临时目录 */
const makeDir = (prefix: string): string =>
  fs.mkdtempSync(path.join(os.tmpdir(), prefix));

describe('TTS 合成缓存', () => {
  it('相同参数生成相同键，任一参数变化生成不同键', () => {
    const base = buildTtsCacheKey({
      engine: 'local',
      model: 'mms-en',
      voice: 'am_female',
      rate: 0,
      volume: 80,
      text: '开工啦',
    });
    expect(
      buildTtsCacheKey({
        engine: 'local',
        model: 'mms-en',
        voice: 'am_female',
        rate: 0,
        volume: 80,
        text: '开工啦',
      }),
    ).toBe(base);
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(
      buildTtsCacheKey({
        engine: 'local',
        model: 'mms-en',
        voice: 'am_male',
        rate: 0,
        volume: 80,
        text: '开工啦',
      }),
    ).not.toBe(base);
    expect(
      buildTtsCacheKey({
        engine: 'local',
        model: 'mms-en',
        voice: 'am_female',
        rate: 2,
        volume: 80,
        text: '开工啦',
      }),
    ).not.toBe(base);
  });

  it('写入后可命中，未命中返回 null', async () => {
    const dir = makeDir('tts-cache-');
    const source = path.join(dir, 'source.wav');
    fs.writeFileSync(source, Buffer.from('wav'));

    const target = await storeTtsCache('abc', source, dir);
    expect(target).toBe(path.join(dir, 'abc.wav'));
    expect(await findTtsCache('abc', dir)).toBe(target);
    expect(await findTtsCache('missing', dir)).toBeNull();
  });

  it('统计占用并可清空', async () => {
    const dir = makeDir('tts-cache-');
    const sourceDir = makeDir('tts-source-');
    const source = path.join(sourceDir, 'source.wav');
    fs.writeFileSync(source, Buffer.alloc(10));
    await storeTtsCache('one', source, dir);
    await storeTtsCache('two', source, dir);

    const usage = await getTtsCacheUsage(dir);
    expect(usage.files).toBe(2);
    expect(usage.bytes).toBe(20);

    const cleared = await clearTtsCache(dir);
    expect(cleared).toEqual({ clearedBytes: 20, clearedFiles: 2 });
    expect(await getTtsCacheUsage(dir)).toEqual({ bytes: 0, files: 0 });
  });

  it('超出容量时淘汰最久未使用文件', async () => {
    const dir = makeDir('tts-cache-');
    const first = path.join(dir, 'first.wav');
    const second = path.join(dir, 'second.wav');
    fs.writeFileSync(first, Buffer.alloc(6));
    fs.writeFileSync(second, Buffer.alloc(6));
    const now = Date.now();
    fs.utimesSync(first, new Date(now - 20_000), new Date(now - 20_000));
    fs.utimesSync(second, new Date(now - 10_000), new Date(now - 10_000));

    await pruneTtsCache(dir, 8);

    expect(fs.existsSync(first)).toBe(false);
    expect(fs.existsSync(second)).toBe(true);
  });
});
