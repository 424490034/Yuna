// info 临时文件创建 handler - 接收文本内容，写入临时文件，返回路径
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { v4 as uuidv4 } from 'uuid';
import { app } from 'electron';
import type { LogicFuncProps } from '../../router';

// info 临时文件创建响应类型
interface CreateTempResponse {
  success: boolean;
  filePath?: string;
  fileName?: string;
  fileSize?: number;
  error?: string;
}

// info 临时文件创建请求类型
interface CreateTempRequest {
  // info 文本内容
  content: string;
  // info 可选文件扩展名（默认 .txt）
  extension?: string;
  // info 可选文件名（不含扩展名）
  fileName?: string;
}

// info 创建临时文件
export async function handleCreateTemp(
  requestData: LogicFuncProps<CreateTempResponse, CreateTempRequest>,
): Promise<{ data: CreateTempResponse }> {
  const { requestBody } = requestData;
  const { body } = requestBody;
  const { content, extension = '.txt', fileName } = body;

  if (!content) {
    return { data: { success: false, error: '文本内容不能为空' } };
  }

  try {
    // info 确定临时目录
    const userDataPath = app.getPath('userData');
    const tempDir = join(userDataPath, 'composer', 'temp');

    // info 确保目录存在
    if (!existsSync(tempDir)) {
      await mkdir(tempDir, { recursive: true });
    }

    // info 生成文件名
    const ext = extension.startsWith('.') ? extension : `.${extension}`;
    const name = fileName || uuidv4();
    const fullFileName = `${name}${ext}`;
    const filePath = join(tempDir, fullFileName);

    // info 写入文件
    await writeFile(filePath, content, 'utf-8');

    return { data: { success: true, filePath, fileName: fullFileName, fileSize: Buffer.byteLength(content, 'utf-8') } };
  } catch (error) {
    return { data: { success: false, error: `创建临时文件失败: ${(error as Error).message}` } };
  }
}