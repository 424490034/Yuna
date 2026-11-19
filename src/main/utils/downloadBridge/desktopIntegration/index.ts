export {
  DESKTOP_ENTRY_FILENAME,
  DESKTOP_ENTRY_MARKER_KEY,
  DESKTOP_ENTRY_MARKER_VALUE,
  DESKTOP_ICON_FILENAME,
  DESKTOP_ICON_MISSING_WARNING,
  DESKTOP_MIME_TYPES,
  DESKTOP_PROTOCOL_SCHEMES,
  DESKTOP_STATE_FILENAME,
  DESKTOP_UNSUPPORTED_WARNING,
} from './constants';
export {
  buildDesktopEntryContent,
  buildDesktopMimeList,
  escapeDesktopExecArg,
  hasDesktopProtocolHandler,
  isManagedDesktopEntry,
} from './desktopEntry';
export {
  installDesktopIntegration,
  uninstallDesktopIntegration,
} from './installer';
export {
  assertDesktopSafePath,
  hasDesktopControlCharacters,
  isDesktopPathInside,
  resolveDesktopDataHome,
  resolveDesktopExecPath,
  resolveDesktopHomeDirectory,
  resolveDesktopIconSourcePath,
  resolveDesktopIntegrationPaths,
} from './paths';
export { getDesktopIntegrationStatus } from './status';
export {
  readDesktopIntegrationState,
  writeDesktopIntegrationState,
} from './state';
export type {
  DesktopIntegrationInstallInput,
  DesktopIntegrationInstallResult,
  DesktopIntegrationIo,
  DesktopIntegrationOptions,
  DesktopIntegrationPaths,
  DesktopIntegrationRuntimeKind,
  DesktopIntegrationStatus,
  DesktopIntegrationUninstallResult,
} from './types';
