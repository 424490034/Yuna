// info Favicon 服务统一导出
export { FaviconService } from './faviconService';
export { FaviconTaskQueue } from './faviconTaskQueue';
export { FaviconEventEmitter } from './faviconEventEmitter';
export { fetchFavicon } from './faviconFetcher';
export {
  extractFaviconCandidates,
  parseManifest,
  buildDefaultFaviconUrl,
  pickBestFaviconUrl,
} from './faviconParser';
export { processDataUrl } from './faviconDataUrlProcessor';
export { processFaviconBuffer } from './faviconProcessor';
export {
  FaviconEventName,
  FAVICON_MAX_BYTE_SIZE,
  FAVICON_FETCH_TIMEOUT_MS,
  FAVICON_MAX_CONCURRENCY,
  FAVICON_BATCH_REFRESH_LIMIT,
  FAVICON_BATCH_QUERY_LIMIT,
} from './faviconConstants';
