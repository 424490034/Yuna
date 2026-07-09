/**
 * 文件共享浏览器 — API hooks（参考 project/apis 模式）
 */
import { useRequest } from '../../../hooks/useRequest';
import type { SharedFolderItem } from '../types';

/**
 * 创建文件夹
 */
export const useCreateFolder = () =>
  useRequest<
    { success: boolean },
    { folderName: string; baseUrl: string }
  >(
    {
      url: '/public-api/share/folder/create/assign/folder',
      method: 'post',
    },
    { manual: true },
  );

/**
 * 获取远端剪贴板内容
 */
export const useReadClipboard = () =>
  useRequest<{ type: string; data: string; mimeType?: string }, null>(
    {
      url: '/public-api/share/folder/now/clipboard',
      method: 'post',
    },
    { manual: true },
  );

/**
 * 写入远端剪贴板
 */
export const useWriteClipboard = () =>
  useRequest<{ success: boolean }, { text: string }>(
    {
      url: '/public-api/share/folder/write/in/clipboard',
      method: 'post',
    },
    { manual: true },
  );

/**
 * 获取运行中的共享文件夹列表
 * 公开接口，不附带认证 token
 */
export const useShareFolderRunningList = () =>
  useRequest<
    { list: SharedFolderItem[]; total: number },
    null
  >(
    {
      url: '/public-api/public/share/folder/running/list',
      method: 'get',
    },
    { withAuth: false },
  );
