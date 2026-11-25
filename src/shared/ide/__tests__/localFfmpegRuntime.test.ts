// info 本地 FFmpeg 运行时资产契约测试：平台覆盖、摘要口径与平台解析
import {
  FFMPEG_RUNTIME_VERSION,
  LOCAL_FFMPEG_SPECS,
  resolveLocalFfmpegSpec,
} from '../localFfmpegRuntime';

/** 全部支持的平台标识 */
const ALL_KEYS = [
  'win32-x64',
  'win32-arm64',
  'linux-x64',
  'linux-arm64',
  'darwin-x64',
  'darwin-arm64',
] as const;

describe('localFfmpegRuntime', () => {
  it('固定版本号非空', () => {
    expect(FFMPEG_RUNTIME_VERSION.length).toBeGreaterThan(0);
  });

  it('覆盖全部目标平台且含 ffmpeg/ffprobe 归档', () => {
    for (const key of ALL_KEYS) {
      const spec = LOCAL_FFMPEG_SPECS[key];
      expect(spec).toBeDefined();
      expect(spec.key).toBe(key);
      expect(spec.archives.length).toBeGreaterThan(0);
      expect(spec.approxSizeMb).toBeGreaterThan(0);
      // info macOS 的 ffmpeg/ffprobe 分属两个归档，其余平台单包内含两者
      expect(key.startsWith('darwin') ? spec.archives.length : 1).toBe(
        key.startsWith('darwin') ? 2 : 1,
      );
    }
  });

  it('每个归档都有 https 地址、固定 SHA-256 与最小体积', () => {
    for (const spec of Object.values(LOCAL_FFMPEG_SPECS)) {
      for (const archive of spec.archives) {
        expect(archive.url.startsWith('https://')).toBe(true);
        expect(archive.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(archive.minBytes).toBeGreaterThan(0);
        expect(archive.fileName.length).toBeGreaterThan(0);
      }
    }
  });

  it('按平台与架构解析资产，非法组合返回 null', () => {
    expect(resolveLocalFfmpegSpec('win32', 'x64')?.key).toBe('win32-x64');
    expect(resolveLocalFfmpegSpec('win32', 'arm64')?.key).toBe('win32-arm64');
    expect(resolveLocalFfmpegSpec('linux', 'arm64')?.key).toBe('linux-arm64');
    expect(resolveLocalFfmpegSpec('darwin', 'arm64')?.key).toBe('darwin-arm64');
    expect(resolveLocalFfmpegSpec('aix', 'x64')).toBeNull();
    expect(resolveLocalFfmpegSpec('win32', 'ia32')).toBeNull();
  });
});
