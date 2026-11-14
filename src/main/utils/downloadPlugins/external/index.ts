export {
  createExternalPluginManager,
  type ExternalPluginManager,
  type ExternalPluginManagerOptions,
} from './manager';
export {
  buildExternalPluginDefinition,
  type ExternalDefinitionOptions,
} from './definition';
export {
  createExternalPluginRecordStore,
  resolveExternalPluginBaseDir,
  resolvePackageRoot,
  resolveStagingRoot,
} from './recordStore';
export type {
  PackageIntegrityResult,
  PackageIntegrityStatus,
} from './packageIntegrity';
export type {
  PackageSignatureResult,
  PackageSignatureStatus,
  PluginSignatureFile,
  TrustedPluginKey,
} from './signature';
export type {
  DownloadPluginDiagnostics,
  DownloadPluginDiagnosticsItem,
  DownloadPluginGraphEdge,
  DownloadPluginGraphNode,
  DownloadPluginHookContribution,
  DownloadPluginInstallRecord,
  DownloadPluginInstallResult,
  DownloadPluginInstalledState,
  DownloadPluginRuleContribution,
  DownloadPluginSourceType,
  DownloadPluginSyncResult,
} from './externalTypes';
