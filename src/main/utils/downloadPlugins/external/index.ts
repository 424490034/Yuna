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
  PluginConsentRequiredError,
  inspectInstallExternalPlugin,
  inspectUpdateExternalPlugin,
} from './lifecycle';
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
  PluginTrustRootSource,
  PluginTrustRootStatus,
  TrustedPluginKey,
  TrustRootResolution,
} from './signature';
export {
  ALL_URLS_PATTERN,
  MAX_HOST_PERMISSIONS,
  assertUrlAllowedByHostPermissions,
  hostPermissionRisk,
  parseHostPermission,
  parseHostPermissions,
  type HostPermissionRisk,
} from './hostPermissions';
export {
  checkEngineCompatibility,
  resolveHostVersion,
  type EngineCompatibilityResult,
} from './compatibility';
export type {
  DownloadPluginDiagnostics,
  DownloadPluginDiagnosticsItem,
  DownloadPluginGraphEdge,
  DownloadPluginGraphNode,
  DownloadPluginHookContribution,
  DownloadPluginInstallOptions,
  DownloadPluginInstallOutcome,
  DownloadPluginInstallRecord,
  DownloadPluginInstallResult,
  DownloadPluginInstalledState,
  DownloadPluginRuleContribution,
  DownloadPluginSourceType,
  DownloadPluginSyncResult,
} from './externalTypes';
