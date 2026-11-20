export {
  assertExtensionOrigin,
  isClientOriginValid,
  isExtensionOrigin,
  isFirefoxSourceUuid,
  isValidExtensionId,
  isValidHostHeader,
  isValidInstallationId,
  parseExtensionOrigin,
} from './originPolicy';
export type { ExtensionOriginInfo } from './originPolicy';
export {
  assertSafeDownloadUrl,
  isPrivateAddress,
  isPrivateHostname,
  redactUrlForLog,
  resolveHostAddresses,
  sanitizeFilename,
  sanitizeReferer,
  sanitizeUserAgent,
} from './urlPolicy';
export type { HostResolver } from './urlPolicy';
