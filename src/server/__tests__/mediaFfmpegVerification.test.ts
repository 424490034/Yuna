import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describeHeadlessFfmpegVerification } from '../core/media/ffmpegVerification';

/** 临时目录 */
let tempDir = '';

/** 创建临时目录 */
beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'headless-ffmpeg-'));
});

/** 清理临时目录 */
afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

/**
 * 写入测试用可执行文件
 * @param content 内容
 * @returns 文件路径
 */
const writeBinary = (content: Buffer): string => {
  const target = path.join(tempDir, 'ffmpeg.exe');
  fs.writeFileSync(target, content);
  return target;
};

/** 构造 Windows PE 文件头 */
const peBuffer = (): Buffer => {
  const buffer = Buffer.alloc(2048);
  buffer[0] = 0x4d;
  buffer[1] = 0x5a;
  return buffer;
};

describe('Headless FFmpeg 校验状态', () => {
  it('配置摘要且匹配时报告已校验', async () => {
    const content = peBuffer();
    const digest = createHash('sha256').update(content).digest('hex');
    const result = await describeHeadlessFfmpegVerification(
      writeBinary(content),
      {
        platform: 'win32',
        env: {
          YUNA_FFMPEG_SHA256: digest,
          YUNA_FFMPEG_MIN_BYTES: '1',
        },
      },
    );

    expect(result?.status).toBe('verified');
    expect(result?.digestConfigured).toBe(true);
  });

  it('摘要不匹配时报告校验失败', async () => {
    const result = await describeHeadlessFfmpegVerification(
      writeBinary(peBuffer()),
      {
        platform: 'win32',
        env: {
          YUNA_FFMPEG_SHA256: 'b'.repeat(64),
          YUNA_FFMPEG_MIN_BYTES: '1',
        },
      },
    );

    expect(result?.status).toBe('failed');
    expect(result?.issues.map((issue) => issue.code)).toContain(
      'sha256-mismatch',
    );
  });

  it('未配置摘要时报告可用但未校验', async () => {
    const result = await describeHeadlessFfmpegVerification(
      writeBinary(peBuffer()),
      {
        platform: 'win32',
        env: {
          YUNA_FFMPEG_MIN_BYTES: '1',
        },
      },
    );

    expect(result?.status).toBe('unverified');
    expect(result?.message).toContain('未执行完整性校验');
  });

  it('未提供路径时返回 null', async () => {
    await expect(describeHeadlessFfmpegVerification(null)).resolves.toBeNull();
  });
});
