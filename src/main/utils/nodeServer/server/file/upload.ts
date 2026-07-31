// info 文件上传 handler - 接收文件数据，写入存储目录，含哈希去重
import { writeFile, mkdir, stat } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { app } from 'electron';
import sharp from 'sharp';
import type { LogicFuncProps } from '../../router';

// info 图片压缩阈值（>1MB 自动压缩）
const COMPRESS_THRESHOLD = 1 * 1024 * 1024;

// info 需要压缩的图片扩展名
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp']);

// info 大图片自动压缩（sharp）
async function compressImageIfNeeded(
  buffer: Buffer,
  ext: string,
): Promise<Buffer> {
  if (buffer.length <= COMPRESS_THRESHOLD) return buffer;
  try {
    let compressed: Buffer;
    switch (ext) {
      case '.jpg':
      case '.jpeg':
        compressed = await sharp(buffer).jpeg({ quality: 80 }).toBuffer();
        break;
      case '.webp':
        compressed = await sharp(buffer).webp({ quality: 80 }).toBuffer();
        break;
      case '.png':
        compressed = await sharp(buffer)
          .png({ compressionLevel: 9 })
          .toBuffer();
        break;
      default:
        return buffer;
    }
    return compressed.length < buffer.length ? compressed : buffer;
  } catch {
    return buffer;
  }
}

// info 文件上传响应类型
interface FileUploadResponse {
  success: boolean;
  filePath?: string;
  fileName?: string;
  fileSize?: number;
  hash?: string;
  deduplicated?: boolean;
  error?: string;
}

// info 文件上传请求类型
interface FileUploadRequest {
  // info 文件数据（base64 编码，可含 data:... 前缀）
  data: string;
  // info 原始文件名
  originalName?: string;
  // info 可选子目录
  subDir?: string;
}

// info 从 base64 data URL 中提取纯 base64 数据
function extractBase64Data(data: string): string {
  const commaIndex = data.indexOf(',');
  if (commaIndex !== -1) {
    return data.slice(commaIndex + 1);
  }
  return data;
}

// info 上传文件到存储目录（含哈希去重）
export async function handleFileUpload(
  requestData: LogicFuncProps<FileUploadResponse, FileUploadRequest>,
): Promise<{ data: FileUploadResponse }> {
  const { requestBody } = requestData;
  const { body } = requestBody;
  const { data, originalName, subDir } = body;

  if (!data) {
    return { data: { success: false, error: '文件数据不能为空' } };
  }

  try {
    // info 确定存储目录
    const userDataPath = app.getPath('userData');
    const uploadDir = subDir
      ? join(userDataPath, 'composer', 'uploads', subDir)
      : join(userDataPath, 'composer', 'uploads');

    // info 确保目录存在
    if (!existsSync(uploadDir)) {
      await mkdir(uploadDir, { recursive: true });
    }

    // info 提取纯 base64 数据
    const base64Data = extractBase64Data(data);
    const buffer = Buffer.from(base64Data, 'base64');

    // info 图片 >1MB 自动压缩
    const ext = originalName ? extname(originalName).toLowerCase() : '';
    const finalBuffer = IMAGE_EXTENSIONS.has(ext)
      ? await compressImageIfNeeded(buffer, ext)
      : buffer;

    // info 计算哈希用于去重
    const hash = createHash('sha256').update(finalBuffer).digest('hex');
    const hashFileName = `${hash}${ext || ''}`;
    const hashFilePath = join(uploadDir, hashFileName);

    // info 检查是否已存在相同哈希的文件（去重）
    if (existsSync(hashFilePath)) {
      const existingStats = await stat(hashFilePath);
      return {
        data: {
          success: true,
          filePath: hashFilePath,
          fileName: hashFileName,
          fileSize: existingStats.size,
          hash,
          deduplicated: true,
        },
      };
    }

    // info 写入文件
    await writeFile(hashFilePath, finalBuffer);

    return {
      data: {
        success: true,
        filePath: hashFilePath,
        fileName: hashFileName,
        fileSize: finalBuffer.length,
        hash,
        deduplicated: false,
      },
    };
  } catch (error) {
    return {
      data: {
        success: false,
        error: `上传文件失败: ${(error as Error).message}`,
      },
    };
  }
}
