// info 粘贴图片保存 handler - 接收 base64 图片数据，保存到应用存储目录
// info >1MB 自动压缩（与 cherry-studio 对齐）
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { v4 as uuidv4 } from 'uuid';
import { app } from 'electron';
import sharp from 'sharp';
import type { LogicFuncProps } from '../../router';

// info 压缩阈值（1MB）
const COMPRESS_THRESHOLD = 1 * 1024 * 1024;

// info 图片保存响应类型
interface SavePastedImageResponse {
  success: boolean;
  filePath?: string;
  fileName?: string;
  error?: string;
}

// info 图片保存请求类型
interface SavePastedImageRequest {
  // info base64 图片数据（不含 data:image/... 前缀，或含前缀均可）
  data: string;
  // info 可选的文件名（不含扩展名）
  fileName?: string;
  // info 可选子目录名
  subDir?: string;
}

// info 获取图片扩展名
function getImageExtension(data: string): string {
  if (data.startsWith('data:image/png')) return '.png';
  if (data.startsWith('data:image/jpeg') || data.startsWith('data:image/jpg')) return '.jpg';
  if (data.startsWith('data:image/gif')) return '.gif';
  if (data.startsWith('data:image/webp')) return '.webp';
  if (data.startsWith('data:image/svg')) return '.svg';
  if (data.startsWith('data:image/bmp')) return '.bmp';
  return '.png'; // 默认
}

// info 从 base64 data URL 中提取纯 base64 数据
function extractBase64Data(data: string): string {
  const commaIndex = data.indexOf(',');
  if (commaIndex !== -1) {
    return data.slice(commaIndex + 1);
  }
  return data;
}

// info 压缩图片 >1MB 时使用 sharp 重编码
// info 保持原格式，JPEG/WebP quality 80，PNG 压缩级别 9
async function compressImageIfNeeded(buffer: Buffer, ext: string): Promise<Buffer> {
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
        compressed = await sharp(buffer).png({ compressionLevel: 9 }).toBuffer();
        break;
      default:
        // info gif/svg/bmp 不压缩
        return buffer;
    }
    // info 压缩后若反而更大（小图元数据膨胀），返回原 buffer
    return compressed.length < buffer.length ? compressed : buffer;
  } catch {
    // info 压缩失败时回退到原文件
    return buffer;
  }
}

// info 保存粘贴图片到应用存储目录
export async function handleSavePastedImage(
  requestData: LogicFuncProps<SavePastedImageResponse, SavePastedImageRequest>,
): Promise<{ data: SavePastedImageResponse }> {
  const { requestBody } = requestData;
  const { body } = requestBody;
  const { data, fileName, subDir } = body;

  if (!data) {
    return { data: { success: false, error: '图片数据不能为空' } };
  }

  try {
    // info 确定存储目录
    const userDataPath = app.getPath('userData');
    const imagesDir = subDir
      ? join(userDataPath, 'composer', 'images', subDir)
      : join(userDataPath, 'composer', 'images');

    // info 确保目录存在
    if (!existsSync(imagesDir)) {
      await mkdir(imagesDir, { recursive: true });
    }

    // info 生成文件名
    const ext = getImageExtension(data);
    const name = fileName || uuidv4();
    const fullFileName = `${name}${ext}`;
    const filePath = join(imagesDir, fullFileName);

    // info 提取纯 base64 数据，压缩后写入
    const base64Data = extractBase64Data(data);
    const buffer = Buffer.from(base64Data, 'base64');
    const finalBuffer = await compressImageIfNeeded(buffer, ext);
    await writeFile(filePath, finalBuffer);

    return { data: { success: true, filePath, fileName: fullFileName } };
  } catch (error) {
    return { data: { success: false, error: `保存图片失败: ${(error as Error).message}` } };
  }
}