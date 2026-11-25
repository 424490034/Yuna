// info 本地模型 FFmpeg 运行时契约（固定版本、平台资产、校验摘要与镜像类型）
// info 主进程下载服务与渲染层面板共用本文件，避免版本与哈希口径漂移

/** 固定 FFmpeg 构建标识（BtbN 快照版本） */
export const FFMPEG_RUNTIME_VERSION = 'N-129267-g9ec5cf1aac';

/** 归档下载来源类型：github 可走 GitHub 镜像，direct 仅支持自定义镜像前缀 */
export type FfmpegArchiveMirror = 'github' | 'direct';

/** 单个下载归档 */
export interface LocalFfmpegArchive {
  /** 本地落盘文件名 */
  fileName: string;
  /** 稳定下载地址 */
  url: string;
  /** 镜像类型 */
  mirror: FfmpegArchiveMirror;
  /** SHA-256 摘要（小写十六进制） */
  sha256: string;
  /** 允许的最小字节数（防止截断包被当作成功） */
  minBytes: number;
}

/** 本地 FFmpeg 平台标识 */
export type LocalFfmpegPlatformKey =
  | 'win32-x64'
  | 'win32-arm64'
  | 'linux-x64'
  | 'linux-arm64'
  | 'darwin-x64'
  | 'darwin-arm64';

/** 平台资产清单 */
export interface LocalFfmpegSpec {
  /** 平台标识 */
  key: LocalFfmpegPlatformKey;
  /** 归档列表（macOS 为 ffmpeg/ffprobe 两个归档） */
  archives: readonly LocalFfmpegArchive[];
  /** 下载体积（MB，展示用） */
  approxSizeMb: number;
}

/** BtbN 快照标签（固定版本，避免上游 latest 漂移） */
const BTBN_TAG = 'autobuild-2026-11-24-12-41';

/** BtbN 资产直链 */
const btbnUrl = (fileName: string): string =>
  `https://github.com/BtbN/FFmpeg-Builds/releases/download/${BTBN_TAG}/${fileName}`;

/** Martin Riedl macOS 构建基线目录 */
const MARTIN_MACOS_BASE = 'https://ffmpeg.martin-riedl.de/download/macos';

/** Martin Riedl 归档直链（buildId 固定，版本 9.1） */
const martinUrl = (arch: 'amd64' | 'arm64', buildId: string, fileName: string): string =>
  `${MARTIN_MACOS_BASE}/${arch}/${buildId}_9.1/${fileName}`;

/** 全部平台资产表（哈希取自上游 checksums/sha256 清单） */
export const LOCAL_FFMPEG_SPECS: Record<LocalFfmpegPlatformKey, LocalFfmpegSpec> = {
  'win32-x64': {
    key: 'win32-x64',
    approxSizeMb: 196,
    archives: [
      {
        fileName: 'ffmpeg-win64-gpl.zip',
        url: btbnUrl('ffmpeg-N-129267-g9ec5cf1aac-win64-gpl.zip'),
        mirror: 'github',
        sha256: '32cbd8dbacb8ab625f33799a12ca500ba3ef6161a8f9989d158fde9c4d0a71d7',
        minBytes: 180 * 1024 * 1024,
      },
    ],
  },
  'win32-arm64': {
    key: 'win32-arm64',
    approxSizeMb: 139,
    archives: [
      {
        fileName: 'ffmpeg-winarm64-gpl.zip',
        url: btbnUrl('ffmpeg-N-129267-g9ec5cf1aac-winarm64-gpl.zip'),
        mirror: 'github',
        sha256: '219b627023a5a7784d2d19930a67097157b0614b03f547fc13b96abc5a7c4439',
        minBytes: 130 * 1024 * 1024,
      },
    ],
  },
  'linux-x64': {
    key: 'linux-x64',
    approxSizeMb: 152,
    archives: [
      {
        fileName: 'ffmpeg-linux64-gpl.tar.xz',
        url: btbnUrl('ffmpeg-N-129267-g9ec5cf1aac-linux64-gpl.tar.xz'),
        mirror: 'github',
        sha256: '17030ca1c9c7e40bfaecb46a1c57292704a3ac8b853a62ee117b3a4b10c518e1',
        minBytes: 140 * 1024 * 1024,
      },
    ],
  },
  'linux-arm64': {
    key: 'linux-arm64',
    approxSizeMb: 128,
    archives: [
      {
        fileName: 'ffmpeg-linuxarm64-gpl.tar.xz',
        url: btbnUrl('ffmpeg-N-129267-g9ec5cf1aac-linuxarm64-gpl.tar.xz'),
        mirror: 'github',
        sha256: '32ea09918512e76ece3a207481b1c6b072c2ef1ee4a02d9d334b7ab41c93fbe2',
        minBytes: 120 * 1024 * 1024,
      },
    ],
  },
  'darwin-x64': {
    key: 'darwin-x64',
    approxSizeMb: 65,
    archives: [
      {
        fileName: 'ffmpeg-darwin-x64.zip',
        url: martinUrl('amd64', '1795212433', 'ffmpeg.zip'),
        mirror: 'direct',
        sha256: '35b3d82cccc2c1d644d49d15f5e57eb913a08ef68f798042c90eecec62c51f1e',
        minBytes: 30 * 1024 * 1024,
      },
      {
        fileName: 'ffprobe-darwin-x64.zip',
        url: martinUrl('amd64', '1795212433', 'ffprobe.zip'),
        mirror: 'direct',
        sha256: '41ca7b7cba7992e33f1da3f1bf54db8ec103a4d387b1bfac3162062e8b1074ad',
        minBytes: 30 * 1024 * 1024,
      },
    ],
  },
  'darwin-arm64': {
    key: 'darwin-arm64',
    approxSizeMb: 55,
    archives: [
      {
        fileName: 'ffmpeg-darwin-arm64.zip',
        url: martinUrl('arm64', '1795207104', 'ffmpeg.zip'),
        mirror: 'direct',
        sha256: '1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1',
        minBytes: 25 * 1024 * 1024,
      },
      {
        fileName: 'ffprobe-darwin-arm64.zip',
        url: martinUrl('arm64', '1795207104', 'ffprobe.zip'),
        mirror: 'direct',
        sha256: '6ef2df5f575042923a28537ab37adf936f28bf3e7b85de23a1447ed447ec1dbd',
        minBytes: 25 * 1024 * 1024,
      },
    ],
  },
};

/**
 * 解析当前平台的本地 FFmpeg 资产
 * @param platform Node 平台标识
 * @param arch CPU 架构
 * @returns 资产清单；不支持的平台返回 null
 */
export function resolveLocalFfmpegSpec(
  platform: string,
  arch: string,
): LocalFfmpegSpec | null {
  /** 仅支持 x64 与 arm64 两种架构 */
  if (arch !== 'x64' && arch !== 'arm64') {
    return null;
  }
  if (platform !== 'win32' && platform !== 'linux' && platform !== 'darwin') {
    return null;
  }
  const key = `${platform}-${arch}` as LocalFfmpegPlatformKey;
  return LOCAL_FFMPEG_SPECS[key] ?? null;
}
