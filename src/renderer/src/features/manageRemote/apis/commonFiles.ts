import { useRequest } from '../../../hooks/useRequest';
import type {
  CommonFileActionResponse,
  CommonFileDeleteRequest,
  CommonFileOpenRequest,
  CommonFilesListRequest,
  CommonFilesListResponse,
  CommonFilesRootPathRequest,
  CommonFilesRootPathResponse,
} from '../../../../../main/utils/nodeServer/server/commonFiles/types';

// info 导出常用文件类型
export type {
  CommonFileActionResponse,
  CommonFileDeleteRequest,
  CommonFileItem,
  CommonFileKind,
  CommonFileOpenRequest,
  CommonFileUploadResponse,
  CommonMediaKind,
  CommonFilesRootType,
  CommonFilesListRequest,
  CommonFilesListResponse,
  CommonFilesRootPathRequest,
  CommonFilesRootPathResponse,
} from '../../../../../main/utils/nodeServer/server/commonFiles/types';

// info 查询常用文件根路径
export const useCommonFilesRootPath = () =>
  useRequest<CommonFilesRootPathResponse, CommonFilesRootPathRequest>(
    {
      url: '/common/files/root-path',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 查询常用文件列表
export const useCommonFilesList = () =>
  useRequest<CommonFilesListResponse, CommonFilesListRequest>(
    {
      url: '/common/files/list',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 打开常用文件
export const useCommonFilesOpen = () =>
  useRequest<CommonFileActionResponse, CommonFileOpenRequest>(
    {
      url: '/common/files/open',
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 删除常用文件
export const useCommonFilesDelete = () =>
  useRequest<CommonFileActionResponse, CommonFileDeleteRequest>(
    {
      url: '/common/files/delete',
      method: 'post',
    },
    {
      manual: true,
    },
  );
