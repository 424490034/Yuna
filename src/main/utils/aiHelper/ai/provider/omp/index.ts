// info OMP 新增 Provider 能力统一入口（定义 / 凭据 / 目录 / 发现 / OAuth / 探测 / 预热）

export {
  getOmpProviderDefinition,
  listOmpProviderDefinitions,
  resolveOmpProviderId,
  resolveOmpProviderBaseUrl,
  resolveOmpProviderBaseUrlForVendor,
  findOmpProviderEnvApiKey,
} from './registry';
export type { OmpEnv, OmpEnvApiKey } from './registry';

export { OMP_PROVIDER_DEFINITIONS } from './definitions';
export type {
  OmpOAuthBrowserConfig,
  OmpProviderApi,
  OmpProviderAuthMode,
  OmpProviderDefinition,
  OmpSeedModel,
  OmpSignOutCredential,
  OmpSignOutHook,
  OmpSignOutOptions,
  OmpSignOutResult,
} from './types';

export { evaluateOmpProviderCredential } from './credentialGate';
export type {
  OmpCredentialDecision,
  OmpCredentialGateInput,
  OmpCredentialSkipReason,
  OmpCredentialSource,
  OmpOAuthCredential,
} from './credentialGate';

export {
  buildOmpSeedCatalog,
  mergeOmpProviderCatalog,
  DEFAULT_OMP_CATALOG_MAX_MISSES,
} from './catalogMerge';
export type {
  MergeOmpCatalogInput,
  MergeOmpCatalogResult,
  OmpCatalogModelEntry,
  OmpFreshModel,
  OmpModelUsage,
  OmpProviderCatalog,
} from './catalogMerge';

export { discoverOmpProviderModels } from './discovery';
export type {
  OmpDiscoveryFetch,
  OmpModelDiscoveryInput,
  OmpModelDiscoveryResult,
} from './discovery';

export { generateOmpPkce, createOmpOAuthState } from './oauthPkce';
export type { OmpPkcePair } from './oauthPkce';

export { startOmpOAuthCallbackServer } from './oauthCallbackServer';
export type {
  OmpOAuthCallbackServer,
  StartOmpOAuthCallbackServerInput,
} from './oauthCallbackServer';

export { runOmpBrowserOAuthLogin } from './oauthBrowserLogin';
export type {
  OmpBrowserLoginInput,
  OmpBrowserLoginOutcome,
} from './oauthBrowserLogin';

export { ompOAuthCredentialStore } from './credentialStore';
export type {
  OmpOAuthCredentialSaveResult,
  OmpOAuthCredentialStore,
  OmpOAuthCredentialStoreError,
} from './credentialStore';

export { timingSafeEqualBytes, timingSafeEqualString } from './secureCompare';

export {
  buildOmpOAuthAuthorizeUrl,
  exchangeOmpOAuthCode,
  parseOmpCallbackInput,
  resolveOmpOAuthCallback,
  awaitOmpOAuthCallback,
  runOmpSignOut,
  DEFAULT_OMP_OAUTH_CALLBACK_TIMEOUT_MS,
} from './oauthFlow';
export type {
  OmpFetch,
  OmpOAuthAuthorizeInput,
  OmpOAuthCallbackInput,
  OmpOAuthCallbackResult,
  OmpOAuthCallbackWaitOptions,
  OmpOAuthCallbackWaitResult,
  OmpOAuthTokenExchangeInput,
  OmpOAuthTokenResult,
  OmpSignOutInput,
} from './oauthFlow';

export {
  pollOmpDeviceCodeFlow,
  OmpDeviceCodeError,
} from './deviceCode';
export type {
  OmpDeviceCodeErrorKind,
  OmpDeviceCodeFlowOptions,
  OmpDeviceCodePollResult,
} from './deviceCode';

export {
  validateOmpOpenAICompatibleApiKey,
  validateOmpAnthropicCompatibleApiKey,
  validateOmpApiKeyAgainstModelsEndpoint,
  OmpApiKeyValidationError,
} from './apiKeyValidation';
export type {
  OmpAnthropicCompatibleValidationOptions,
  OmpModelsEndpointValidationOptions,
  OmpOpenAICompatibleValidationOptions,
  OmpValidationFetch,
} from './apiKeyValidation';

export {
  getOmpProviderHooks,
  setOmpProviderHooks,
  resetOmpProviderHooksForTesting,
} from './providerHooks';
export type {
  OmpProviderHooks,
  OmpProviderImageHook,
  OmpProviderImageHookInput,
  OmpProviderStreamHook,
  OmpProviderStreamHookInput,
} from './providerHooks';

export {
  runOmpThinkingProbe,
  resolveOmpThinkingProbeFormats,
  classifyOmpThinkingProbeOutcome,
} from './thinkingProbe';
export type {
  OmpThinkingAttemptRunner,
  OmpThinkingEffort,
  OmpThinkingProbeAttempt,
  OmpThinkingProbeAttemptResult,
  OmpThinkingProbeFormat,
  OmpThinkingProbeInput,
  OmpThinkingProbeResult,
} from './thinkingProbe';

export {
  prewarmOmpProviderConnection,
  resetOmpPrewarmForTesting,
} from './prewarm';
export type {
  OmpPrewarmFetch,
  OmpPrewarmInput,
  OmpPrewarmResult,
} from './prewarm';
