import fs from 'fs';
import { NodeIPCServerUrl } from '../../consts/router';
import { LogicFuncProps } from '../index';

type ReadFileResponse = { success: true; content: string } | { success: false; error: string };
type WriteFileResponse = { success: true } | { success: false; error: string };

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

export default {
  /** 读取文件内容（校验大小，超出 10MB 返回错误） */
  [NodeIPCServerUrl.NotepadReadFile]: async function ({
    requestBody: { body },
  }: LogicFuncProps<ReadFileResponse, { filePath: string }>) {
    const { filePath } = body;
    try {
      // 检查文件是否存在及大小
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) {
        return { success: false, error: '路径不是文件' };
      }
      if (stat.size > MAX_FILE_SIZE) {
        return { success: false, error: '文件超过 10MB 限制，暂不支持打开' };
      }
      const content = fs.readFileSync(filePath, 'utf-8');
      return { success: true, content };
    } catch (err) {
      const message = (err as NodeJS.ErrnoException).code === 'ENOENT'
        ? '文件不存在'
        : (err as NodeJS.ErrnoException).code === 'EACCES'
          ? '无权限读取文件'
          : `读取失败: ${(err as Error).message}`;
      return { success: false, error: message };
    }
  },

  /** 写入文件内容 */
  [NodeIPCServerUrl.NotepadWriteFile]: async function ({
    requestBody: { body },
  }: LogicFuncProps<WriteFileResponse, { filePath: string; content: string }>) {
    const { filePath, content } = body;
    try {
      fs.writeFileSync(filePath, content, 'utf-8');
      return { success: true };
    } catch (err) {
      return { success: false, error: `写入失败: ${(err as Error).message}` };
    }
  },
};
