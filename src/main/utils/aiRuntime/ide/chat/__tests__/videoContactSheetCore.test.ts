/**
 * videoContactSheetCore 测试 — 网格边界、等距采样与 ffmpeg 参数（TDD）。
 */
import { describe, expect, it } from '@jest/globals';

import {
  buildThumbExtractArgs,
  buildTileArgs,
  computeContactSheetLayout,
  CONTACT_SHEET_DEFAULT_THUMB_WIDTH,
  CONTACT_SHEET_MAX_THUMBS,
  CONTACT_SHEET_MAX_THUMB_WIDTH,
  CONTACT_SHEET_MIN_THUMB_WIDTH,
  selectSampleTimes,
} from '../videoContactSheetCore';

describe('computeContactSheetLayout', () => {
  it('缺省为 6 帧 3 列 2 行、单帧 320 宽', () => {
    expect(computeContactSheetLayout()).toEqual({
      thumbs: 6,
      cols: 3,
      rows: 2,
      thumbWidth: CONTACT_SHEET_DEFAULT_THUMB_WIDTH,
    });
  });

  it('帧数、列数与单帧宽度均有上界', () => {
    const layout = computeContactSheetLayout({ thumbs: 999, cols: 999, thumbWidth: 9999 });
    expect(layout.thumbs).toBe(CONTACT_SHEET_MAX_THUMBS);
    expect(layout.cols).toBeLessThanOrEqual(6);
    expect(layout.rows).toBe(Math.ceil(layout.thumbs / layout.cols));
    expect(layout.thumbWidth).toBe(CONTACT_SHEET_MAX_THUMB_WIDTH);
  });

  it('非法值回落默认值且列数不超过帧数', () => {
    const layout = computeContactSheetLayout({ thumbs: 1, cols: 5, thumbWidth: 1 });
    expect(layout.thumbs).toBe(1);
    expect(layout.cols).toBe(1);
    expect(layout.rows).toBe(1);
    expect(layout.thumbWidth).toBe(CONTACT_SHEET_MIN_THUMB_WIDTH);
  });

  it('非有限值使用默认边界', () => {
    const layout = computeContactSheetLayout({
      thumbs: Number.NaN,
      cols: Number.POSITIVE_INFINITY,
      thumbWidth: Number.NEGATIVE_INFINITY,
    });
    expect(layout.thumbs).toBe(6);
    expect(layout.cols).toBe(3);
    expect(layout.thumbWidth).toBe(CONTACT_SHEET_DEFAULT_THUMB_WIDTH);
  });
});

describe('selectSampleTimes', () => {
  it('按等距中心点采样', () => {
    expect(selectSampleTimes({ durationSec: 60, thumbs: 6 })).toEqual([5, 15, 25, 35, 45, 55]);
  });

  it('时长未知时按秒序号兜底', () => {
    expect(selectSampleTimes({ durationSec: undefined, thumbs: 3 })).toEqual([0, 1, 2]);
    expect(selectSampleTimes({ durationSec: 0, thumbs: 2 })).toEqual([0, 1]);
  });

  it('帧数下限为 1', () => {
    expect(selectSampleTimes({ durationSec: 10, thumbs: 0 })).toEqual([5]);
  });
});

describe('buildThumbExtractArgs', () => {
  it('时间定位在输入前、只取一帧且宽高等比收敛到有界方框', () => {
    const args = buildThumbExtractArgs({
      inputPath: 'C:/tmp/clip.mp4',
      outputPath: 'C:/tmp/thumb-0.png',
      seconds: 12.5,
      thumbWidth: 320,
    });
    expect(args.indexOf('-ss')).toBeGreaterThanOrEqual(0);
    expect(args.indexOf('-ss')).toBeLessThan(args.indexOf('-i'));
    expect(args).toEqual(
      expect.arrayContaining([
        '-i',
        'C:/tmp/clip.mp4',
        '-frames:v',
        '1',
        '-vf',
        'scale=320:320:force_original_aspect_ratio=decrease',
      ]),
    );
    expect(args[args.length - 1]).toBe('C:/tmp/thumb-0.png');
  });
});

describe('buildTileArgs', () => {
  it('先合并单帧流再拼成网格', () => {
    const args = buildTileArgs({
      thumbPaths: ['a.png', 'b.png', 'c.png'],
      outputPath: 'C:/tmp/sheet.png',
      cols: 2,
      rows: 2,
    });
    const filterIndex = args.indexOf('-filter_complex');
    expect(filterIndex).toBeGreaterThanOrEqual(0);
    expect(args[filterIndex + 1]).toContain('concat=n=3:v=1:a=0');
    expect(args[filterIndex + 1]).toContain('tile=2x2');
    expect(args.filter((arg) => arg === '-i')).toHaveLength(3);
    expect(args[args.length - 1]).toBe('C:/tmp/sheet.png');
  });
});
