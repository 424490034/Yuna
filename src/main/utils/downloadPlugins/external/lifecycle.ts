export {
  PluginConsentRequiredError,
  buildPreview,
  readPackageForInspection,
  resolvePreviousSnapshot,
  warnUnsignedPlugin,
  type ExternalPluginLifecycleContext,
} from './lifecycleShared';
export {
  inspectInstallExternalPlugin,
  inspectUpdateExternalPlugin,
} from './lifecycleInspect';
export { installExternalPlugin } from './lifecycleInstall';
export { updateExternalPlugin } from './lifecycleUpdate';
export { uninstallExternalPlugin } from './lifecycleUninstall';
