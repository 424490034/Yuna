import { NodeIPCServerUrl } from '../../consts/router';
import {
  createFolder,
  deleteBookmarkNode,
  importBookmarks,
  queryBookmarks,
  reorderBookmarkNodes,
  saveBookmark,
  updateFolder,
} from '../../server/edge/bookmarks';

export default {
  [NodeIPCServerUrl.EdgeBookmarksQuery]: queryBookmarks,
  [NodeIPCServerUrl.EdgeBookmarksSave]: saveBookmark,
  [NodeIPCServerUrl.EdgeBookmarksFolderCreate]: createFolder,
  [NodeIPCServerUrl.EdgeBookmarksFolderUpdate]: updateFolder,
  [NodeIPCServerUrl.EdgeBookmarksDelete]: deleteBookmarkNode,
  [NodeIPCServerUrl.EdgeBookmarksReorder]: reorderBookmarkNodes,
  [NodeIPCServerUrl.EdgeBookmarksImport]: importBookmarks,
};
