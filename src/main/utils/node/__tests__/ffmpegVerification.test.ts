import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildFfmpegSignaturePayload,
  verifyFfmpegBinary,
} from '../ffmpegVerification';

/** 临时目录 */
let tempDir = '';

/** 创建临时目录 */
beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ffmpeg-verify-'));
});

/** 清理临时目录 */
afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

/**
 * 写入测试用可执行文件
 * @param name 文件名
 * @param content 内容
 * @returns 文件路径
 */
const writeBinary = (name: string, content: Buffer): string => {
  const target = path.join(tempDir, name);
  fs.writeFileSync(target, content);
  return target;
};

/** 构造 Windows PE 文件头 */
const peBuffer = (size = 2048): Buffer => {
  const buffer = Buffer.alloc(size);
  buffer[0] = 0x4d;
  buffer[1] = 0x5a;
  return buffer;
};

/** 计算 SHA-256 */
const sha256 = (content: Buffer): string =>
  createHash('sha256').update(content).digest('hex');

describe('FFmpeg 二进制校验', () => {
  it('摘要匹配时通过校验', async () => {
    const content = peBuffer();
    const binaryPath = writeBinary('ffmpeg.exe', content);
    const result = await verifyFfmpegBinary({
      name: 'ffmpeg',
      path: binaryPath,
      platform: 'win32',
      env: {
        YUNA_FFMPEG_SHA256: sha256(content),
        YUNA_FFMPEG_MIN_BYTES: '1',
      },
    });

    expect(result.status).toBe('verified');
    expect(result.digestConfigured).toBe(true);
    expect(result.signatureChecked).toBe(false);
    expect(result.sha256).toBe(sha256(content));
  });

  it('摘要不匹配时失败', async () => {
    const binaryPath = writeBinary('ffmpeg.exe', peBuffer());
    const result = await verifyFfmpegBinary({
      name: 'ffmpeg',
      path: binaryPath,
      platform: 'win32',
      env: {
        YUNA_FFMPEG_SHA256: 'a'.repeat(64),
        YUNA_FFMPEG_MIN_BYTES: '1',
      },
    });

    expect(result.status).toBe('failed');
    expect(result.issues.map((issue) => issue.code)).toContain(
      'sha256-mismatch',
    );
  });

  it('大小不符合期望时失败', async () => {
    const binaryPath = writeBinary('ffmpeg.exe', peBuffer());
    const result = await verifyFfmpegBinary({
      name: 'ffmpeg',
      path: binaryPath,
      platform: 'win32',
      env: {
        YUNA_FFMPEG_MIN_BYTES: '8192',
      },
    });

    expect(result.status).toBe('failed');
    expect(result.issues.map((issue) => issue.code)).toContain('size-mismatch');
  });

  it('文件类型不可执行时失败', async () => {
    const binaryPath = writeBinary('ffmpeg.exe', Buffer.from('not executable'));
    const result = await verifyFfmpegBinary({
      name: 'ffmpeg',
      path: binaryPath,
      platform: 'win32',
      env: {
        YUNA_FFMPEG_MIN_BYTES: '1',
      },
    });

    expect(result.status).toBe('failed');
    expect(result.issues.map((issue) => issue.code)).toContain(
      'invalid-executable',
    );
  });

  it('未配置摘要或签名时报告未校验', async () => {
    const binaryPath = writeBinary('ffmpeg.exe', peBuffer());
    const result = await verifyFfmpegBinary({
      name: 'ffmpeg',
      path: binaryPath,
      platform: 'win32',
      env: {
        YUNA_FFMPEG_MIN_BYTES: '1',
      },
    });

    expect(result.status).toBe('unverified');
    expect(result.digestConfigured).toBe(false);
    expect(result.signatureChecked).toBe(false);
    expect(result.message).toContain('未执行完整性校验');
  });

  it('签名有效时通过校验', async () => {
    const content = peBuffer();
    const binaryPath = writeBinary('ffmpeg.exe', content);
    const digest = sha256(content);
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const payload = buildFfmpegSignaturePayload({
      name: 'ffmpeg',
      sha256: digest,
      sizeBytes: content.length,
    });
    const signature = sign(null, payload, privateKey).toString('base64');
    const result = await verifyFfmpegBinary({
      name: 'ffmpeg',
      path: binaryPath,
      platform: 'win32',
      env: {
        YUNA_FFMPEG_SIGNATURE: signature,
        YUNA_FFMPEG_PUBLIC_KEY: publicKey
          .export({ type: 'spki', format: 'pem' })
          .toString(),
        YUNA_FFMPEG_MIN_BYTES: '1',
      },
    });

    expect(result.status).toBe('verified');
    expect(result.signatureChecked).toBe(true);
  });

  it('签名无效时失败', async () => {
    const content = peBuffer();
    const binaryPath = writeBinary('ffmpeg.exe', content);
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const payload = buildFfmpegSignaturePayload({
      name: 'ffmpeg',
      sha256: sha256(Buffer.from('other')),
      sizeBytes: content.length,
    });
    const signature = sign(null, payload, privateKey).toString('base64');
    const result = await verifyFfmpegBinary({
      name: 'ffmpeg',
      path: binaryPath,
      platform: 'win32',
      env: {
        YUNA_FFMPEG_SIGNATURE: signature,
        YUNA_FFMPEG_PUBLIC_KEY: publicKey
          .export({ type: 'spki', format: 'pem' })
          .toString(),
        YUNA_FFMPEG_MIN_BYTES: '1',
      },
    });

    expect(result.status).toBe('failed');
    expect(result.issues.map((issue) => issue.code)).toContain(
      'signature-invalid',
    );
  });

  it('ffprobe 不继承 ffmpeg 的签名与公钥', async () => {
    const binaryPath = writeBinary('ffprobe.exe', peBuffer());
    const result = await verifyFfmpegBinary({
      name: 'ffprobe',
      path: binaryPath,
      platform: 'win32',
      env: {
        YUNA_FFMPEG_SIGNATURE: 'ffmpeg-only-signature',
        YUNA_FFMPEG_PUBLIC_KEY: 'ffmpeg-only-public-key',
        YUNA_FFPROBE_MIN_BYTES: '1',
      },
    });

    expect(result.status).toBe('unverified');
    expect(result.signatureChecked).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain(
      'missing-digest',
    );
  });

  it('发布元数据提供摘要时通过校验', async () => {
    const content = peBuffer();
    const binaryPath = writeBinary('ffmpeg.exe', content);
    fs.writeFileSync(
      path.join(tempDir, 'ffmpeg-release.json'),
      JSON.stringify({
        binaries: {
          ffmpeg: { sha256: sha256(content), minBytes: 1 },
        },
      }),
      'utf8',
    );
    const result = await verifyFfmpegBinary({
      name: 'ffmpeg',
      path: binaryPath,
      platform: 'win32',
      env: {},
    });

    expect(result.status).toBe('verified');
    expect(result.digestConfigured).toBe(true);
  });
});
