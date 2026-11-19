import { spawnSync } from 'node:child_process';

/** 检测超时 */
const DETECT_TIMEOUT_MS = 2000;

/** 已缓存的检测结果 */
let cachedDetection: { available: boolean; version?: string } | null = null;

/** 解析二进制来源 */
export const resolveBinary = (envName: string, fallback: string): string => {
  const configured = process.env[envName]?.trim();
  return configured || fallback;
};

/** 检测 FFmpeg */
const detect = (): { available: boolean; version?: string } => {
  const binary = resolveBinary('YUNA_FFMPEG_PATH', 'ffmpeg');
  try {
    const result = spawnSync(binary, ['-version'], {
      encoding: 'utf8',
      timeout: DETECT_TIMEOUT_MS,
    });
    if (result.status !== 0) {
      return { available: false };
    }
    const firstLine = (result.stdout || '').split(/\r?\n/)[0] ?? '';
    const match = /ffmpeg version ([^\s]+)/i.exec(firstLine);
    return { available: true, version: match?.[1] };
  } catch {
    return { available: false };
  }
};

/**
 * 读取并缓存检测结果
 * @returns FFmpeg 检测结果
 */
export const detectFfmpeg = (): { available: boolean; version?: string } => {
  if (!cachedDetection) {
    cachedDetection = detect();
  }
  return cachedDetection;
};
