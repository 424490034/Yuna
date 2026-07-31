// info 文件元数据获取 handler - 接收文件路径，返回文件元数据
import { stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { lookup } from 'mime-types';
import type { LogicFuncProps } from '../../router';

// info 文件元数据响应类型
interface FileGetResponse {
  success: boolean;
  name?: string;
  extension?: string;
  size?: number;
  mimeType?: string;
  createdAt?: string;
  modifiedAt?: string;
  error?: string;
}

// info 文件元数据请求类型
interface FileGetRequest {
  // info 文件绝对路径
  filePath: string;
}

// info 获取文件元数据
export async function handleFileGet(
  requestData: LogicFuncProps<FileGetResponse, FileGetRequest>,
): Promise<{ data: FileGetResponse }> {
  const { requestBody } = requestData;
  const { body } = requestBody;
  const { filePath } = body;

  if (!filePath) {
    return { data: { success: false, error: '文件路径不能为空' } };
  }

  try {
    const stats = await stat(filePath);
    const ext = extname(filePath);
    const mimeType = lookup(ext) || 'application/octet-stream';

    return {
      data: {
        success: true,
        name: basename(filePath),
        extension: ext,
        size: stats.size,
        mimeType,
        createdAt: stats.birthtime.toISOString(),
        modifiedAt: stats.mtime.toISOString(),
      },
    };
  } catch (error) {
    return { data: { success: false, error: `获取文件信息失败: ${(error as Error).message}` } };
  }
}