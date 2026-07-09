import {
  CommonFileActionResponse,
  CommonFileDeleteRequest,
  CommonFileDropRequest,
  CommonFileOpenRequest,
  CommonFilesListRequest,
  CommonFilesListResponse,
  CommonFilesPasteClipboardRequest,
  CommonFilesPasteClipboardResponse,
  CommonFilesRootPathRequest,
  CommonFilesRootPathResponse,
} from '../../../../main/utils/nodeServer/server/commonFiles/types';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// info 常用文件类型导出
export type {
  CommonFileActionResponse,
  CommonFileDeleteRequest,
  CommonFileDropRequest,
  CommonFileItem,
  CommonFileKind,
  CommonFileOpenRequest,
  CommonFilesListRequest,
  CommonFilesListResponse,
  CommonFilesPasteClipboardRequest,
  CommonFilesPasteClipboardResponse,
  CommonFilesRootPathRequest,
  CommonFilesRootPathResponse,
  CommonFilesRootType,
  CommonMediaKind,
} from '../../../../main/utils/nodeServer/server/commonFiles/types';

// info 常用目录根路径接口
export const useCommonFilesRootPath = () =>
  useRequest<CommonFilesRootPathResponse, CommonFilesRootPathRequest>(
    {
      url: NodeIPCServerUrl.CommonFilesRootPath,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 常用文件列表接口
export const useCommonFilesList = () =>
  useRequest<CommonFilesListResponse, CommonFilesListRequest>(
    {
      url: NodeIPCServerUrl.CommonFilesList,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 常用文件剪贴板粘贴接口
export const useCommonFilesPasteClipboard = () =>
  useRequest<CommonFilesPasteClipboardResponse, CommonFilesPasteClipboardRequest>(
    {
      url: NodeIPCServerUrl.CommonFilesPasteClipboard,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 常用文件打开接口
export const useCommonFilesOpen = () =>
  useRequest<CommonFileActionResponse, CommonFileOpenRequest>(
    {
      url: NodeIPCServerUrl.CommonFilesOpen,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 常用文件删除接口
export const useCommonFilesDelete = () =>
  useRequest<CommonFileActionResponse, CommonFileDeleteRequest>(
    {
      url: NodeIPCServerUrl.CommonFilesDelete,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 常用文件拖拽落盘接口
export const useCommonFilesDrop = () =>
  useRequest<CommonFileActionResponse, CommonFileDropRequest>(
    {
      url: NodeIPCServerUrl.CommonFilesDrop,
      method: 'post',
    },
    {
      manual: true,
    },
  );
