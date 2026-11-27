/**
 * videoContactSheetCore — 视频联系表布局与参数纯核心。
 *
 * 口径：等距采样时间、网格边界、单帧抽取与拼接参数构造。
 * 进程执行与临时文件 IO 由服务层承担。
 */

/** 联系表默认帧数 */
export const CONTACT_SHEET_DEFAULT_THUMBS = 6;
/** 联系表最大帧数上限 */
export const CONTACT_SHEET_MAX_THUMBS = 12;
/** 联系表默认列数 */
export const CONTACT_SHEET_DEFAULT_COLS = 3;
/** 联系表最大列数上限 */
export const CONTACT_SHEET_MAX_COLS = 6;
/** 单帧默认宽度（像素） */
export const CONTACT_SHEET_DEFAULT_THUMB_WIDTH = 320;
/** 单帧最小宽度（像素） */
export const CONTACT_SHEET_MIN_THUMB_WIDTH = 64;
/** 单帧最大宽度（像素） */
export const CONTACT_SHEET_MAX_THUMB_WIDTH = 640;

/** 联系表布局结果 */
export interface ContactSheetLayout {
  /** 帧数 */
  thumbs: number;
  /** 列数 */
  cols: number;
  /** 行数 */
  rows: number;
  /** 单帧宽度 */
  thumbWidth: number;
}

/** 联系表布局入参 */
export interface ContactSheetLayoutInput {
  /** 期望帧数，缺省取默认值 */
  thumbs?: number;
  /** 期望列数，缺省取默认值 */
  cols?: number;
  /** 单帧宽度，缺省取默认值 */
  thumbWidth?: number;
}

/** 将数值收敛到合法整数区间，非法值回落默认值 */
function clampInt(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  const base = value === undefined || !Number.isFinite(value) ? fallback : Math.floor(value);
  return Math.min(max, Math.max(min, base));
}

/** 计算联系表布局（帧数、列数、行数与单帧宽度均有界） */
export function computeContactSheetLayout(
  input: ContactSheetLayoutInput = {},
): ContactSheetLayout {
  const thumbs = clampInt(
    input.thumbs,
    1,
    CONTACT_SHEET_MAX_THUMBS,
    CONTACT_SHEET_DEFAULT_THUMBS,
  );
  const colsFallback = Math.min(CONTACT_SHEET_DEFAULT_COLS, thumbs);
  const cols = clampInt(
    input.cols,
    1,
    Math.min(CONTACT_SHEET_MAX_COLS, thumbs),
    colsFallback,
  );
  const thumbWidth = clampInt(
    input.thumbWidth,
    CONTACT_SHEET_MIN_THUMB_WIDTH,
    CONTACT_SHEET_MAX_THUMB_WIDTH,
    CONTACT_SHEET_DEFAULT_THUMB_WIDTH,
  );
  return { thumbs, cols, rows: Math.ceil(thumbs / cols), thumbWidth };
}

/** 等距采样时间入参 */
export interface SampleTimesInput {
  /** 视频时长（秒），未知为 undefined */
  durationSec: number | undefined;
  /** 采样帧数 */
  thumbs: number;
}

/**
 * 计算等距采样时间（秒）。
 * 时长可用时取每格中心点；时长未知时按秒序号兜底，交由抽帧结果过滤空帧。
 */
export function selectSampleTimes(input: SampleTimesInput): number[] {
  const thumbs = Math.max(1, Math.floor(input.thumbs));
  const duration = input.durationSec;
  if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
    return Array.from({ length: thumbs }, (_, index) =>
      Number(((duration * (index + 0.5)) / thumbs).toFixed(3)),
    );
  }
  return Array.from({ length: thumbs }, (_, index) => index);
}

/** 单帧抽取参数入参 */
export interface ThumbExtractArgsInput {
  /** 源视频绝对路径 */
  inputPath: string;
  /** 单帧输出路径 */
  outputPath: string;
  /** 抽取时间点（秒） */
  seconds: number;
  /** 单帧宽度 */
  thumbWidth: number;
}

/** 构造单帧抽取参数（`-ss` 置于 `-i` 前；按宽高等比收敛到有界方框内） */
export function buildThumbExtractArgs(input: ThumbExtractArgsInput): string[] {
  const bound = input.thumbWidth;
  return [
    '-ss',
    input.seconds.toFixed(3),
    '-i',
    input.inputPath,
    '-frames:v',
    '1',
    '-vf',
    `scale=${bound}:${bound}:force_original_aspect_ratio=decrease`,
    input.outputPath,
  ];
}

/** 拼接参数入参 */
export interface TileArgsInput {
  /** 已抽出的单帧路径（按时间顺序） */
  thumbPaths: readonly string[];
  /** 联系表输出路径 */
  outputPath: string;
  /** 列数 */
  cols: number;
  /** 行数 */
  rows: number;
}

/** 构造拼接参数：先 concat 单帧为一条流，再 tile 成网格 */
export function buildTileArgs(input: TileArgsInput): string[] {
  const inputs = input.thumbPaths.flatMap((thumb) => ['-i', thumb]);
  const concat = input.thumbPaths.map((_, index) => `[${index}:v]`).join('');
  const filter = `${concat}concat=n=${input.thumbPaths.length}:v=1:a=0,tile=${input.cols}x${input.rows}`;
  return [...inputs, '-filter_complex', filter, '-frames:v', '1', input.outputPath];
}
