import type { LogicFuncProps } from '../../router';
import { EdgeBookmarkStore } from '../../store/edge/bookmarks';
import type {
  EdgeBookmarksDeleteRequest,
  EdgeBookmarksFolderCreateRequest,
  EdgeBookmarksFolderUpdateRequest,
  EdgeBookmarksImportRequest,
  EdgeBookmarksReorderRequest,
  EdgeBookmarksSaveRequest,
  EdgeBookmarksQueryRequest,
} from '../../types/edge/bookmarks';

export type EdgeBookmarksQueryResponse = Awaited<ReturnType<typeof EdgeBookmarkStore.queryTree>>;
export type EdgeBookmarksSaveResponse = Awaited<ReturnType<typeof EdgeBookmarkStore.saveBookmark>>;
export type EdgeBookmarksFolderCreateResponse = Awaited<ReturnType<typeof EdgeBookmarkStore.createFolder>>;
export type EdgeBookmarksFolderUpdateResponse = Awaited<ReturnType<typeof EdgeBookmarkStore.updateFolder>>;
export type EdgeBookmarksDeleteResponse = Awaited<ReturnType<typeof EdgeBookmarkStore.deleteNode>>;
export type EdgeBookmarksReorderResponse = Awaited<ReturnType<typeof EdgeBookmarkStore.reorderNodes>>;
export type EdgeBookmarksImportResponse = Awaited<ReturnType<typeof EdgeBookmarkStore.importBookmarks>>;

type EdgeBookmarksQueryProps = LogicFuncProps<
  EdgeBookmarksQueryResponse,
  EdgeBookmarksQueryRequest
>;

type EdgeBookmarksSaveProps = LogicFuncProps<
  EdgeBookmarksSaveResponse,
  EdgeBookmarksSaveRequest
>;

type EdgeBookmarksFolderCreateProps = LogicFuncProps<
  EdgeBookmarksFolderCreateResponse,
  EdgeBookmarksFolderCreateRequest
>;

type EdgeBookmarksFolderUpdateProps = LogicFuncProps<
  EdgeBookmarksFolderUpdateResponse,
  EdgeBookmarksFolderUpdateRequest
>;

type EdgeBookmarksDeleteProps = LogicFuncProps<
  EdgeBookmarksDeleteResponse,
  EdgeBookmarksDeleteRequest
>;

type EdgeBookmarksReorderProps = LogicFuncProps<
  EdgeBookmarksReorderResponse,
  EdgeBookmarksReorderRequest
>;

type EdgeBookmarksImportProps = LogicFuncProps<
  EdgeBookmarksImportResponse,
  EdgeBookmarksImportRequest
>;

export const queryBookmarks = async (_: EdgeBookmarksQueryProps) => {
  return {
    data: await EdgeBookmarkStore.queryTree(),
  };
};

export const saveBookmark = async (requestData: EdgeBookmarksSaveProps) => {
  const {
    requestBody: { body },
  } = requestData;

  return {
    data: await EdgeBookmarkStore.saveBookmark(body),
  };
};

export const createFolder = async (requestData: EdgeBookmarksFolderCreateProps) => {
  const {
    requestBody: { body },
  } = requestData;

  return {
    data: await EdgeBookmarkStore.createFolder(body),
  };
};

export const updateFolder = async (requestData: EdgeBookmarksFolderUpdateProps) => {
  const {
    requestBody: { body },
  } = requestData;

  return {
    data: await EdgeBookmarkStore.updateFolder(body),
  };
};

export const deleteBookmarkNode = async (requestData: EdgeBookmarksDeleteProps) => {
  const {
    requestBody: {
      body: { nodeId },
    },
  } = requestData;

  return {
    data: await EdgeBookmarkStore.deleteNode(nodeId),
  };
};

export const reorderBookmarkNodes = async (requestData: EdgeBookmarksReorderProps) => {
  const {
    requestBody: { body },
  } = requestData;

  return {
    data: await EdgeBookmarkStore.reorderNodes(body.parentId, body.orderedIds),
  };
};

export const importBookmarks = async (requestData: EdgeBookmarksImportProps) => {
  const {
    requestBody: { body },
  } = requestData;

  return {
    data: await EdgeBookmarkStore.importBookmarks(body),
  };
};
