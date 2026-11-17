/**
 * heifDecodeCore — HEIC/HEIF/AVIF 外部解码纯核心（AG4）。
 *
 * 口径：ffmpeg 版本探测与兼容性判定、单帧有界解码参数、JPEG 质量档序列。
 * 进程执行与临时文件 IO 由服务层承担。
 */

/** ffmpeg 发布版本（主/次版本号） */
export interface FfmpegRelease {
  /** 主版本 */
  major: number;
  /** 次版本 */
  minor: number;
}

/** HEIF 静图 JPEG 质量档：先近无损，再在体积超限时降一档 */
export const HEIF_JPEG_QUALITIES: readonly number[] = [3, 12];

/** 从 `ffmpeg -version` 输出解析发布版本（无编号构建返回 null） */
export function parseFfmpegRelease(stdout: string): FfmpegRelease | null {
  const match = /^ffmpeg version n?(\d+)\.(\d+)/m.exec(stdout);
  if (!match) {
    return null;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor)) {
    return null;
  }
  return { major, minor };
}

/**
 * 判定版本是否支持分块 HEIF 解码（8.1 起）。
 * 版本未知（无编号构建）按支持处理，由实际解码结果兜底。
 */
export function isHeifDecodeSupported(release: FfmpegRelease | null): boolean {
  if (!release) {
    return true;
  }
  return release.major > 8 || (release.major === 8 && release.minor >= 1);
}

/** 单次 HEIF 解码参数入参 */
export interface HeifDecodeArgsInput {
  /** 源文件绝对路径 */
  inputPath: string;
  /** 输出 JPEG 绝对路径 */
  outputPath: string;
  /** JPEG 质量档 */
  quality: number;
}

/** 构造单帧解码参数（`-frames:v 1` 保证多图容器只取首帧） */
export function buildHeifDecodeArgs(input: HeifDecodeArgsInput): string[] {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    input.inputPath,
    '-frames:v',
    '1',
    '-q:v',
    String(input.quality),
    input.outputPath,
  ];
}

/** 单次解码尝试的字节数判定 */
export interface HeifDecodeAttemptsInput {
  /** 各质量档输出字节数（按尝试顺序） */
  sizes: readonly number[];
  /** 目标体积上限 */
  maxBytes: number;
}

/**
 * 在质量档尝试结果中选出首个达标档位。
 * @returns 达标档位下标；全部超限返回 null
 */
export function pickHeifDecodeAttempt(input: HeifDecodeAttemptsInput): number | null {
  for (let index = 0; index < input.sizes.length; index += 1) {
    if (input.sizes[index] <= input.maxBytes) {
      return index;
    }
  }
  return null;
}
