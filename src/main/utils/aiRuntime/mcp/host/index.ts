// info MCP host P0 公共入口
// info modern/legacy 分流、共享 store、惰性启动、崩溃保护、空闲停止与租约回收
// info 默认使用 in-process host；P8-04 daemon 接入后由 createMcpHostAccess 切换到 daemon

export {
  MCP_HOST_ERROR_CODE,
  MCP_MODULE_KIND,
  MCP_MODULE_VERSION,
  MCP_NO_STORE,
  MCP_RESOLVE_METHOD,
  MCP_RESTART_METHOD,
  MCP_ROOTS_METHOD,
  MCP_STALE_OK,
  MCP_STATUS_METHOD,
  OmpMeta,
  decodeHostError,
  encodeHostError,
  encodeJsonLine,
  isRecord,
  mcpIdentity,
  mcpPublicIdentity,
  mcpUnitKey,
  stableStringify,
  JsonLineDecoder,
  type JsonRpcError,
  type McpAttachment,
  type McpAttachRequest,
  type McpEra,
  type McpHostAccess,
  type McpHostErrorData,
  type McpRemoteSpec,
  type McpResolveResult,
  type McpServerSpec,
  type McpStdioSpec,
  type McpTunnel,
  type McpUnitParams,
  type McpUpstreamExit,
  type McpUpstreamStatus,
} from './contract';
export { MCPTransportError, normalizeMCPTransportError } from './errors';
export { McpEndpoint, type McpEndpointOptions } from './endpoint';
export { LocalMcpHost, disposeLocalMcpHost, localMcpHost, type LocalMcpHostOptions } from './local';
export { McpLink, type McpLinkRequestOptions, type OpenMcpLinkOptions } from './link';
export { mcpUpstreams, MCP_LEGACY_INITIALIZE_PARAMS } from './peers';
export type {
  McpChild,
  McpPeer,
  McpPeerDeps,
  McpPeerRequestOptions,
  McpPeerSubscription,
  McpProbeResult,
  McpRoot,
  McpSpawnRequest,
  McpUpstream,
  McpUpstreams,
} from './peer';
export { HttpUpstream, type HttpUpstreamMode } from './remoteHttp';
export { SseUpstream } from './remoteSse';
export { readSseEvents, type SseEvent } from './sseParser';
export {
  MCP_PROTOCOL_VERSION,
  MCP_SUBSCRIPTION_ACKNOWLEDGED,
  MCPErrorCode,
  isCacheableMethod,
  isInputRequiredResult,
  isModernErrorCode,
  requestMeta,
  requestStateOf,
  supportedVersionsOf,
  type McpSubscriptionFilter,
} from './protocol';
export {
  isModelToolNameForServer,
  legacyModelToolName,
  toModelToolName,
  toRawToolName,
} from './toolNaming';
export {
  MCP_ERA_RECHECK_MS,
  MCP_LEGACY_TTL_MS,
  McpStore,
  cacheParamsKey,
  isFresh,
  type McpCacheEntry,
  type McpEraRecord,
} from './store';
export {
  DaemonMcpHostAccess,
  createMcpHostAccess,
  describeMcpHostMode,
  detectMcpDaemon,
  isDaemonBacked,
  resolveMcpHostAccess,
  type McpDaemonClient,
  type McpHostMode,
  type McpHostSelection,
} from './daemon';
export { defaultMcpHostCwd, mcpSpecFromConfig, type McpSpecFromConfigOptions } from './bridge';
