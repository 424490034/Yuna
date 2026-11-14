import activateLegacyImport from './activate';
import addLegacyImportSource from './addSource';
import cancelLegacyImport from './cancel';
import commitLegacyImport from './commit';
import detectLegacyImport from './detect';
import reportLegacyImport from './report';
import scanLegacyImport from './scan';
import { LEGACY_IMPORT_ROUTES } from './routes';

/**
 * 旧版任务迁移路由处理器
 * 需在 nodeServer/consts/router.ts 与 router/aria2/index.ts 注册后生效
 */
export const legacyImportRouter = {
  [LEGACY_IMPORT_ROUTES.detect]: detectLegacyImport,
  [LEGACY_IMPORT_ROUTES.addSource]: addLegacyImportSource,
  [LEGACY_IMPORT_ROUTES.scan]: scanLegacyImport,
  [LEGACY_IMPORT_ROUTES.commit]: commitLegacyImport,
  [LEGACY_IMPORT_ROUTES.report]: reportLegacyImport,
  [LEGACY_IMPORT_ROUTES.cancel]: cancelLegacyImport,
  [LEGACY_IMPORT_ROUTES.activate]: activateLegacyImport,
};

export {
  LEGACY_IMPORT_ROUTES,
  LEGACY_IMPORT_ROUTE_PATHS,
} from './routes';
export type { LegacyImportRouteKey } from './routes';
export type {
  LegacyActivateRequest,
  LegacyActivateResponse,
} from './activate';
export type {
  LegacyAddSourceRequest,
  LegacyAddSourceResponse,
} from './addSource';
export type {
  LegacyCancelRequest,
  LegacyCancelResponse,
} from './cancel';
export type {
  LegacyCommitRequest,
  LegacyCommitResponse,
} from './commit';
export type {
  LegacyDetectRequest,
  LegacyDetectResponse,
} from './detect';
export type {
  LegacyReportRequest,
  LegacyReportResponse,
} from './report';
export type {
  LegacyScanRequest,
  LegacyScanResponse,
} from './scan';
