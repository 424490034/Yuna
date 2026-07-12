/**
 * Notepad 文件读写 API
 *
 * 封装文件读取和写入的自定义 hooks，遵循项目规范强制使用 useRequest。
 * 参照 project/apis 的模块组织模式。
 */
import { NodeIPCServerUrl } from '../../../../src/consts/request';
import { useRequest } from '../../../hooks/useRequest';

export type ReadFileResponse = { success: true; content: string } | { success: false; error: string };
export type WriteFileResponse = { success: true } | { success: false; error: string };

/** 读取文件内容 hook，manual 模式，由调用方触发 refetch */
export const useReadFile = () =>
  useRequest<ReadFileResponse, { filePath: string }>(
    {
      url: NodeIPCServerUrl.NotepadReadFile,
      method: 'post',
    },
    { manual: true },
  );

/** 写入文件内容 hook，manual 模式，由调用方触发 refetch */
export const useWriteFile = () =>
  useRequest<WriteFileResponse, { filePath: string; content: string }>(
    {
      url: NodeIPCServerUrl.NotepadWriteFile,
      method: 'post',
    },
    { manual: true },
  );