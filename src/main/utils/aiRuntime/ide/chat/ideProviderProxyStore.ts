/**
 * ideProviderProxyStore — 「网络代理」域设置读取与归并核心
 *
 * 从 IDE Yuna 设置快照（ide-yuna-settings store）顶层 proxySettings 键
 * 读取全局网络代理原始设置，并提供全局 + 每提供商覆盖的有效代理归并。
 * 供 IDE 聊天链路、Feature Agent 模型解析层、OAuth 刷新/模型发现等
 * 辅助请求链共享（与 ideProviderIdentityStore 同构；独立叶模块，
 * 避免消费方反向依赖 ideChatService 造成循环引用）。
 *
 * 优先级（与设置页/环境变量约定一致）：
 * 1. 提供商覆盖 custom（合法地址）→ 覆盖地址
 * 2. 提供商覆盖 none（直连）→ 压过一切，含环境变量链
 * 3. 设置页全局代理启用（地址合法）→ 全局地址
 * 4. 以上未生效 → 环境变量链 YUNA_PROXY_<范式> → YUNA_PROXY → HTTPS_PROXY → ALL_PROXY
 * 5. 全部未命中 → 不启用（调用方回退默认 fetch 链）
 * NO_PROXY 规则（设置页绕过列表 + 环境变量）不区分来源恒合并，
 * 由代理 fetch 层 per-request 绕过消费。
 */

import { StoreStorageKey } from '../../../../consts';
import { aiLogger } from '../../../logger';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import { resolveProxyFetch } from '../../core/proxyFetch';
import { systemProxyFetch } from '../../observability/customFetch';
import {
  resolveEnvProxy,
  resolveProviderProxy,
  sanitizeProviderProxyOverride,
  type GlobalProxySettings,
  type ResolvedProviderProxy,
} from '../../../../../shared/ide/proxySettings';

/** 代理解析来源（日志诊断用：区分设置页/环境变量/直连层） */
type ProxyResolveSource =
  | 'override-custom'
  | 'override-none'
  | 'settings'
  | 'system-proxy'
  | 'env'
  | 'none';

/**
 * 读取「网络代理」域设置（渲染层经 settings:set 写在快照顶层 proxySettings 键）。
 * 非对象形状时返回 undefined，由代理解析回退默认（关闭代理）。
 */
export function readGlobalProxySettings(): GlobalProxySettings | undefined {
  try {
    const snapshot = getIdeYunaSettingsStore().get(
      StoreStorageKey.IdeYunaSettingsStore,
    ) as { proxySettings?: unknown } | undefined;
    const raw = snapshot?.proxySettings;
    return raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as GlobalProxySettings)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * OAuth 通道 → 环境变量代理键段派生（登录首建 provider 前 / 旧记录缺 paradigm 时兜底）：
 * claude → anthropic，antigravity → gemini，codex → openai-compatible。
 * 与 provider 创建时写入的 paradigm 字段同键空间，保证 env 键跨阶段一致。
 */
export function oauthKindProviderKey(
  kind: 'codex' | 'claude' | 'antigravity',
): string {
  if (kind === 'claude') return 'anthropic';
  if (kind === 'antigravity') return 'gemini';
  return 'openai-compatible';
}

/**
 * 归并解析指定提供商的有效代理（全局设置 + 每提供商覆盖 + 环境变量回退）：
 * - 覆盖优先（custom 启用自定义 / none 直连压过环境变量），否则回退全局设置
 * - 设置页未生效时回退环境变量链（按 providerKey 命中专属键，缺省仅走全局键）
 * - 返回 null 表示未启用代理（调用方不注入 proxyUrl，走默认 fetch 链）
 * - env NO_PROXY/no_proxy 与设置页绕过列表合并，随结果透传给代理 fetch 层
 * - 每次解析打一条 debug（仅代理 host，不泄凭证；source 标注生效层便于排查）
 *
 * @param providerProxyOverride 本地提供商覆盖（provider.proxy）
 * @param platformOverrideRaw 平台（ocp-）覆盖层原始值，优先于本地覆盖
 * @param providerKey 环境变量键段来源（请求范式：anthropic/gemini/openai-compatible；
 *                    缺省时环境变量链跳过专属键，仅走全局键）
 */
export function resolveIdeProviderProxy(
  providerProxyOverride: unknown,
  platformOverrideRaw?: unknown,
  providerKey?: string,
): ResolvedProviderProxy | null {
  // info 平台（ocp-）覆盖优先于本地 provider 内覆盖（与身份预设同语义）
  const override =
    sanitizeProviderProxyOverride(platformOverrideRaw) ??
    sanitizeProviderProxyOverride(providerProxyOverride);
  const env = process.env;
  // info 显式提取环境变量绕过规则（process.env 索引签名与形状参数不直接兼容）
  const settingsResolved = resolveProviderProxy(
    readGlobalProxySettings(),
    override,
    { NO_PROXY: env.NO_PROXY, no_proxy: env.no_proxy },
  );

  // info 覆盖层 custom 合法地址已生效（设置层压过环境变量）
  if (settingsResolved.enabled && override?.mode === 'custom') {
    logProxyResolved('override-custom', settingsResolved, providerKey);
    return settingsResolved;
  }
  // info 覆盖层 none：直连压过一切（含环境变量链）
  if (override?.mode === 'none') {
    aiLogger.debug('[proxy] 代理解析：覆盖直连（压过设置页与环境变量）');
    return null;
  }
  // info 设置页全局代理启用且地址合法（设置层压过环境变量）
  if (settingsResolved.enabled && settingsResolved.url) {
    logProxyResolved('settings', settingsResolved, providerKey);
    return settingsResolved;
  }
  // info 用户显式开启「跟随系统代理」：未配置模型代理时走系统代理（压过环境变量链）
  if (settingsResolved.useSystemProxy) {
    logProxyResolved('system-proxy', settingsResolved, providerKey);
    return settingsResolved;
  }

  // info 设置页未生效 → 环境变量链回退（YUNA_PROXY_<范式> → YUNA_PROXY → HTTPS_PROXY → ALL_PROXY）
  const envUrl = resolveEnvProxy(env, providerKey);
  if (envUrl) {
    const fromEnv: ResolvedProviderProxy = {
      enabled: true,
      url: envUrl,
      useSystemProxy: false,
      // info 绕过规则不因来源为环境变量而缩水（设置页 noProxy 仍生效 + env NO_PROXY 恒合并）
      noProxyRules: settingsResolved.noProxyRules,
    };
    logProxyResolved('env', fromEnv, providerKey);
    return fromEnv;
  }

  logProxyResolved('none', settingsResolved, providerKey, override?.mode);
  return null;
}

/**
 * 代理解析 debug 日志（仅代理 host，不泄凭证；source 标注生效层）。
 * resolved.url 缺省时 host 记 `-`（未启用场景）。
 */
function logProxyResolved(
  source: ProxyResolveSource,
  resolved: ResolvedProviderProxy,
  providerKey?: string,
  overrideMode?: string,
): void {
  let proxyHost = '-';
  if (resolved.enabled && resolved.url) {
    try {
      proxyHost = new URL(resolved.url).host;
    } catch {
      proxyHost = '<unparseable>';
    }
  }
  aiLogger.debug(
    `[proxy] 代理解析：${source === 'none' ? '未启用' : '启用'} source=${source}` +
      ` host=${proxyHost}` +
      `${providerKey ? ` providerKey=${providerKey}` : ''}` +
      `${overrideMode ? ` override=${overrideMode}` : ''}` +
      ` rules=${resolved.noProxyRules.length}`,
  );
}

/**
 * 解析提供商的有效代理 fetch（辅助请求链统一注入入口：OAuth 刷新/登录、
 * 模型发现、健康检查、用量探测等裸 fetch 调用点消费）。
 *
 * - 未启用代理 / 代理构建失败 → 返回 fallback（调用方默认 fetch 链），不阻断主流程
 * - 启用代理 → 返回带本次绕过规则的代理 fetch（规则即时生效，无陈旧缓存）
 *
 * @param providerProxyOverride 本地提供商覆盖（provider.proxy）
 * @param fallback 代理未启用/构建失败时的默认 fetch 链
 * @param providerKey 环境变量键段来源（请求范式；见 resolveIdeProviderProxy）
 */
export async function resolveIdeProviderFetch(
  providerProxyOverride: unknown,
  fallback: typeof globalThis.fetch,
  providerKey?: string,
): Promise<typeof globalThis.fetch> {
  const resolved = resolveIdeProviderProxy(
    providerProxyOverride,
    undefined,
    providerKey,
  );
  // info 显式模型代理未启用但开启跟随系统代理 → 使用默认会话（系统代理）fetch
  if (!resolved?.url) {
    if (resolved?.useSystemProxy) {
      return systemProxyFetch;
    }
    return fallback;
  }
  const proxied = await resolveProxyFetch(resolved.url, resolved.noProxyRules);
  return proxied ?? fallback;
}
