import { NodeIPCServerUrl } from '../../consts/router';
import {
  batchRefreshFavicon,
  cancelFaviconBatch,
  cleanupFavicon,
  queryFavicon,
  queryFaviconBatch,
  refreshFavicon,
  statsFavicon,
} from '../../server/edge/faviconCache';

export default {
  [NodeIPCServerUrl.EdgeFaviconQuery]: queryFavicon,
  [NodeIPCServerUrl.EdgeFaviconQueryBatch]: queryFaviconBatch,
  [NodeIPCServerUrl.EdgeFaviconRefresh]: refreshFavicon,
  [NodeIPCServerUrl.EdgeFaviconBatchRefresh]: batchRefreshFavicon,
  [NodeIPCServerUrl.EdgeFaviconCancelBatch]: cancelFaviconBatch,
  [NodeIPCServerUrl.EdgeFaviconCleanup]: cleanupFavicon,
  [NodeIPCServerUrl.EdgeFaviconStats]: statsFavicon,
};
