// info 本地模型网关身份配方表：按模型绑定行的提供商标识生成上游身份头（纯函数）
// info 配方复用供应商身份预设（providerIdentityRuntime），与 IDE 直连链路的客户端指纹同源

import type { LocalModelGatewayProviderIdentity } from '../../../../../shared/ide/localModelGateway';
import { isLocalModelGatewayProviderIdentity } from '../../../../../shared/ide/localModelGateway';
import {
  buildProviderIdentityHeaders,
  deriveOpencodeThreadIdSessionId,
} from '../../ide/chat/providerIdentityRuntime';

// info 网关请求身份上下文：会话派生源 + 会话头默认填充开关
export interface GatewayIdentityContext {
  // info 会话派生键（客户端 x-yuna-session / x-opencode-session 头原样值）
  sessionKey?: string | null;
  // info 会话键是否来自 opencode 原生头（true = 原样透传，不再派生；false/缺省 = 派生 ses_ 形）
  sessionIsOpencodeNative?: boolean;
  // info 无会话头时的伪会话派生种子（调用方传 providerId:modelId，同模型稳定同会话）
  fallbackSeed?: string | null;
  // info 会话头默认填充开关（仅 opencode-go 消费；缺省 true）
  // info true：无 sessionKey 时按 fallbackSeed 派生稳定伪会话（过上游 MissingSessionID 校验）
  // info false：无 sessionKey 时不下发会话头（无头请求原样透传，尊重上游拒绝策略）
  fillSessionHeader?: boolean;
}

// info 身份配方：标识 → 上游身份头生成函数（default 不注入，返回空对象）
// info claude-code/codex 预设仅 UA/x-app/originator 类指纹；opencode-go 额外携带
// info x-opencode-session（OpenCode Go 套餐准入头，缺失返回 400 MissingSessionID）
const IDENTITY_RECIPES: Record<
  LocalModelGatewayProviderIdentity,
  (context: GatewayIdentityContext) => Record<string, string>
> = {
  default: () => ({}),
  'opencode-go': (context) => {
    const sessionKey = context.sessionKey?.trim() || '';
    // info 默认填充关闭且客户端未传会话头：不下发任何身份头（无头请求原样透传）
    if (!sessionKey && context.fillSessionHeader === false) return {};
    // info 会话头值：opencode 原生头原样透传（保持客户端既有上游亲和）；
    // info 约定头/兜底种子派生 ses_ 形（同输入跨重启稳定）
    const session = sessionKey
      ? context.sessionIsOpencodeNative
        ? sessionKey
        : deriveOpencodeThreadIdSessionId(sessionKey)
      : deriveOpencodeThreadIdSessionId(context.fallbackSeed ?? 'yuna-gateway');
    return buildProviderIdentityHeaders({ preset: 'opencode' }, '0.0.0', session);
  },
  'claude-code': () =>
    buildProviderIdentityHeaders({ preset: 'claude-code' }, '0.0.0'),
  codex: () => buildProviderIdentityHeaders({ preset: 'codex' }, '0.0.0'),
};

// info 解析模型绑定的提供商标识（缺省/非法值回退 default）
export function resolveModelBindingIdentity(
  identity: LocalModelGatewayProviderIdentity | undefined,
): LocalModelGatewayProviderIdentity {
  return isLocalModelGatewayProviderIdentity(identity) ? identity : 'default';
}

// info 按提供商标识构造上游身份头（default 返回空对象；未知值按 default 处理）
// info 返回值交由调用方 spread 进 runtimeConfig.headers（用户显式配置的 headers 后置覆盖）
export function buildGatewayIdentityHeaders(
  identity: LocalModelGatewayProviderIdentity | undefined,
  context: GatewayIdentityContext = {},
): Record<string, string> {
  const resolved = resolveModelBindingIdentity(identity);
  return IDENTITY_RECIPES[resolved](context);
}
