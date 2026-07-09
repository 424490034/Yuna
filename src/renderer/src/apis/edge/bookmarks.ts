import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  EdgeBookmarkImportNode,
  EdgeBookmarkImportResult,
  EdgeBookmarkTreeResponse,
  EdgeBookmarksDeleteRequest,
  EdgeBookmarksFolderCreateRequest,
  EdgeBookmarksFolderUpdateRequest,
  EdgeBookmarksImportRequest,
  EdgeBookmarksImportResponse,
  EdgeBookmarksQueryRequest,
  EdgeBookmarksReorderRequest,
  EdgeBookmarksSaveRequest,
} from '../../../../main/utils/nodeServer/types/edge/bookmarks';

export type {
  EdgeBookmarkImportNode,
  EdgeBookmarkImportResult,
  EdgeBookmarkTreeResponse,
  EdgeBookmarksDeleteRequest,
  EdgeBookmarksFolderCreateRequest,
  EdgeBookmarksFolderUpdateRequest,
  EdgeBookmarksImportRequest,
  EdgeBookmarksImportResponse,
  EdgeBookmarksQueryRequest,
  EdgeBookmarksReorderRequest,
  EdgeBookmarksSaveRequest,
};

export const useEdgeBookmarksQuery = () =>
  useRequest<{ data: EdgeBookmarkTreeResponse }, EdgeBookmarksQueryRequest>(
    {
      url: NodeIPCServerUrl.EdgeBookmarksQuery,
      method: 'post',
      data: {},
    },
    {
      manual: true,
    },
  );

export const useEdgeBookmarksSave = () =>
  useRequest<{ data: EdgeBookmarkTreeResponse }, EdgeBookmarksSaveRequest>(
    {
      url: NodeIPCServerUrl.EdgeBookmarksSave,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useEdgeBookmarksFolderCreate = () =>
  useRequest<{ data: EdgeBookmarkTreeResponse }, EdgeBookmarksFolderCreateRequest>(
    {
      url: NodeIPCServerUrl.EdgeBookmarksFolderCreate,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useEdgeBookmarksFolderUpdate = () =>
  useRequest<{ data: EdgeBookmarkTreeResponse }, EdgeBookmarksFolderUpdateRequest>(
    {
      url: NodeIPCServerUrl.EdgeBookmarksFolderUpdate,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useEdgeBookmarksDelete = () =>
  useRequest<{ data: EdgeBookmarkTreeResponse }, EdgeBookmarksDeleteRequest>(
    {
      url: NodeIPCServerUrl.EdgeBookmarksDelete,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useEdgeBookmarksReorder = () =>
  useRequest<{ data: EdgeBookmarkTreeResponse }, EdgeBookmarksReorderRequest>(
    {
      url: NodeIPCServerUrl.EdgeBookmarksReorder,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useEdgeBookmarksImport = () =>
  useRequest<{ data: EdgeBookmarksImportResponse }, EdgeBookmarksImportRequest>(
    {
      url: NodeIPCServerUrl.EdgeBookmarksImport,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export type EdgeBookmarksImportHookResult = EdgeBookmarkImportResult;
