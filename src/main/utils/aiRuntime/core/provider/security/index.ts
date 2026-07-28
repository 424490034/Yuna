// info 渠道安全模块导出

export { detectInjection, wrapExternalContent, hasInjectionRisk } from './ExternalContentGuard';

export { sanitizeChannelOutput, containsSensitiveInfo } from './OutputSanitizer';

export { resolveWorkspaceFile, isPathWithinWorkspace } from './WorkspaceFileGuard';

export type {
  SecurityCheckResult,
  SecurityWarning,
  SanitizeResult,
  FileAttachment,
  SecurityBoundaryConfig,
} from './types';

export {
  InjectionPatternType,
  SensitiveDataType,
} from './types';