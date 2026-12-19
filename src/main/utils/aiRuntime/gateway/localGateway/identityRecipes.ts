// info 本地模型网关身份配方表：按模型绑定行的提供商标识生成上游身份头（纯函数）
// info 配方复用供应商身份预设（providerIdentityRuntime），与 IDE 直连链路的客户端指纹同口径

import type { LocalModelGatewayProviderIdentity } from '../../../../../shared/ide/localModelGateway';
import { isLocalModelGatewayProviderIdentity } from '../../../../../shared/ide/localModelGateway';
import { buildProviderIdentityHeaders } from '../../ide/chat/providerIdentityRuntime';

// info 网关请求身份上下文：已解析的会话/请求 id + 会话头填充开关
export interface GatewayIdentityContext {
  // info 已解析会话 id（客户端显式原值或内容哈希派生 ses_，每会话稳定）
  sessionId?: string | null;
  // info 会话是否由客户端显式提供（false = 内容哈希/兜底派生，受填充开关约束）
  hadClientSession?: boolean;
  // info 每请求唯一请求 id（msg_<seq>）；缺省时由身份头构造器生成随机 msg_
  requestId?: string | null;
  // info 会话头默认填充开关（仅 opencode-go 消费；缺省 true）
  // info true：派生会话照常下发（过上游 MissingSessionID 校验）
  // info false：派生会话（非客户端显式）不下发身份头（尊重上游拒绝策略）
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
    const sessionId = context.sessionId?.trim() ?? '';
    // info 无解析会话：不下发身份头（保守透传）
    if (!sessionId) return {};
    // info 派生会话（非客户端显式）且显式关闭填充：不下发任何身份头
    if (context.hadClientSession === false && context.fillSessionHeader === false) return {};
    const headers = buildProviderIdentityHeaders({ preset: 'opencode' }, '0.0.0', sessionId);
    // info 用网关解析出的每请求 requestId 覆盖构造器内的随机 msg_（保证 msg_<seq>）
    const requestId = context.requestId?.trim();
    if (requestId) {
      headers['x-opencode-request'] = requestId;
    }
    return headers;
  },
  'claude-code': () => buildProviderIdentityHeaders({ preset: 'claude-code' }, '0.0.0'),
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
