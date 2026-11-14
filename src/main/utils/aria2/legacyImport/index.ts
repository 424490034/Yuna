import { defaultLegacyImportEngineProvider } from './engine';
import { LegacyImportService } from './service';

export * from './types';
export { LegacyImportService, defaultLegacyProfileRoots } from './service';
export {
  authorizeLegacySource,
  digestBytes,
  LEGACY_PROFILE_FILES,
  probeLegacySource,
  readLegacyFile,
  safeLegacyComponent,
  safeLegacyDirectory,
  safeLegacyOutput,
} from './profile';
export {
  createAssumedCapabilities,
  createUnavailableCapabilities,
  decideBtActivation,
  decideHttpActivation,
  defaultLegacyActivationFs,
} from './activation';
export type {
  LegacyActivationDecision,
  LegacyActivationFs,
  LegacyActivationOutcome,
  LegacyPathStat,
} from './activation';
export { authorizeLegacyPath } from './authorization';
export type { LegacyAuthorizedPath } from './authorization';
export {
  parseLegacySession,
  parseSelectFile,
  recognizableType,
} from './sessionParser';
export { scanLegacySource } from './scanner';
export {
  LegacyImportStore,
  createMemoryLegacyImportStore,
} from './store';
export type {
  LegacyImportStoreLike,
  LegacyImportStoreOptions,
} from './store';

/** 默认服务实例 */
let defaultService: LegacyImportService | null = null;

/**
 * 获取默认迁移服务
 * @returns 迁移服务
 */
export const getLegacyImportService = (): LegacyImportService => {
  if (!defaultService) {
    defaultService = new LegacyImportService({
      engine: defaultLegacyImportEngineProvider,
    });
  }
  return defaultService;
};

/**
 * 释放默认迁移服务
 */
export const disposeLegacyImportService = async (): Promise<void> => {
  if (!defaultService) {
    return;
  }
  const service = defaultService;
  defaultService = null;
  await service.drain();
};
