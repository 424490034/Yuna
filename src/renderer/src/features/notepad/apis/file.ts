/**
 * Notepad 文件读写 API
 *
 * 封装文件读取和写入接口，使用已配置 baseURL 的 axiosInstance。
 * 遵循项目 apis 文件夹组织模式。
 */
import { NodeIPCServerUrl } from '../../../../src/consts/request';
import { axiosInstance } from '../../../../setupAxios';

export type ReadFileResponse = { success: true; content: string } | { success: false; error: string };
export type WriteFileResponse = { success: true } | { success: false; error: string };

/** 读取文件内容 */
export const readFile = (filePath: string) =>
  axiosInstance.post<ReadFileResponse>(NodeIPCServerUrl.NotepadReadFile, { filePath });

/** 写入文件内容 */
export const writeFile = (filePath: string, content: string) =>
  axiosInstance.post<WriteFileResponse>(NodeIPCServerUrl.NotepadWriteFile, { filePath, content });