/**
 * osaConfigBridge — IDE 模型设置 → osa-server config.yaml 桥（54 号设计 §三）
 *
 * 职责：
 * 1. 从 IDE 设置快照（IdeYunaSettingsStore）读模型提供商与默认模型，映射为 OSA
 *    config.yaml 的 providers 段（OSA 承认「config 基底 + UI 覆盖」语义）。
 * 2. 以环境变量 OSA_LLM_KEY_<NAME> 的形式把密钥交给 osa-server 子进程（不落盘）。
 * 3. 设置变更时重写 yaml 并经 OSA 既有 `PUT /api/settings` 触发热生效。
 *
 * OSA 侧零改动：OSA_CONFIG / OSA_DATA_DIR / api_key_env 均为其原生机制。
 */

import fs from 'node:fs';
import path from 'node:path';

import { StoreStorageKey } from '../../../consts';
import { getYuanXProviderStore } from '../../openclaw/services/providers/store-instance';
import { getIdeYunaSettingsStore } from '../../aiRuntime/ide/chat/ideYunaSettingsStore';
import { loadLocalModelGatewayConfigs } from '../../aiRuntime/gateway/localGateway/localGatewayConfigStore';
import type { LocalModelGatewayConfig } from '../../../../shared/ide/localModelGateway';

/** IDE 设置快照中提供商形状（与 ideChatService.IdeLlmProviderSnapshot 同构，此处独立声明避免重依赖） */
interface BridgeProviderSnapshot {
  /** 提供商 id */
  id: string;
  /** 展示名 */
  displayName?: string;
  /** 接口地址（OpenAI 兼容 base_url） */
  baseURL?: string;
  /** 密钥（仅用于注入环境变量，不写入 yaml） */
  apiKey?: string;
}

/** IDE 设置快照中模型条目形状（取 osaConfigBridge 所需最小集） */
interface BridgeModelEntrySnapshot {
  /** 条目 id */
  id: string;
  /** 所属提供商 id */
  providerId: string;
  /** 请求名（发往 provider 的模型名；缺省回落条目 id） */
  requestName?: string;
}

/** SA 导入写入的网关模式标记（IdeImport 经 settingsRpc 写入 settings 顶层域） */
interface SuperAgentGatewayMarker {
  /** 绑定的本地模型网关 id */
  gatewayId?: string;
  /** 网关展示名（config.yaml title 用） */
  gatewayName?: string;
  /** SA 侧生成的 provider 名（vault 密钥键与桥接同名同口径） */
  providerName?: string;
  /** 用户导入时选的模型名（roles 四角色用） */
  model?: string;
}

/** IDE 设置快照最小形状（桥接读取用） */
interface BridgeSettingsSnapshot {
  defaultModel?: string;
  /** 平台账户密钥表（宿主预取注入；key = 账户 id，即快照 providerId 去 ocp-/oc- 前缀） */
  keyByAccount?: Record<string, string>;
  /** SA 导入的网关模式标记（存在且网关可用时走网关投影，不读全局密钥） */
  superAgentGateway?: SuperAgentGatewayMarker;
  /** SA 侧删除直连导入提供商时写入的投影排除表（账户 id 列表；排除后不投影进 config.yaml） */
  osaExcludedProviders?: string[];
  models?: {
    providers?: BridgeProviderSnapshot[];
    entries?: BridgeModelEntrySnapshot[];
  };
}

/** 快照提供商 id → 平台账户 id（ocp-<uuid>/oc-<key> 形态剥前缀，其余原样） */
function accountKeyOf(providerId: string): string {
  return providerId.replace(/^oc[p]?-/, '');
}

/** 生成的 OSA 配置（yaml 文本 + 密钥环境变量表） */
export interface OsaConfigArtifact {
  /** config.yaml 文本 */
  yaml: string;
  /** 密钥环境变量（key = OSA_LLM_KEY_<NAME>，value = 明文密钥；仅交子进程） */
  keyEnv: Record<string, string>;
  /** 提供商名 → 该服务下代表模型（roles 段引用用） */
  providerModel: Record<string, string>;
}

/** 上游 config.yaml 全量默认模板（复制自 open-super-agent/config.yaml）。
 *  OSA 的 settings::public() 把 config.yaml 的 providers/roles/limits/computer 等段原样透传给前端，
 *  模板缺段会导致 OSA UI 引导页读 roles.router 崩溃（实机测试已复现），故基底必须是完整模板而非手拼的最小段。 */
const OSA_CONFIG_TEMPLATE = `# 模型按角色配置；任何 OpenAI 兼容接口都可以（DeepSeek / OpenRouter / Ollama / vLLM）。
# 这里是默认值：界面上 设置 → 模型 里能添加服务、填 API Key（存进保险库）、换模型，改过的优先
providers:
  deepseek:
    base_url: https://api.deepseek.com
    api_key_env: DEEPSEEK_API_KEY      # 只写环境变量名，不写明文

roles:
  router:   {provider: deepseek, model: deepseek-flash}
  worker:   {provider: deepseek, model: deepseek-flash}
  reviewer: {provider: deepseek, model: deepseek-flash}
  filter:   {provider: deepseek, model: deepseek-flash}   # webhook 事件的 LLM 过滤，用便宜模型

heavy:
  workers: 3                 # Heavy 模式并行 Worker 数（类似 Grok Heavy）

web:
  search: []                 # 按顺序试，前一家出错、被限流、没结果就换下一家。留空是自动
  fetch: []                  # 同上。自动是 DeepSeek（有的话）→ 直接抓取
  block: [baidu.com]         # 不用的网站（含子域名）
  posts_budget_usd: 0.05

search:
  searxng_url: ""

tools:
  fetch_private: false       # fetch_url 默认不抓本机和内网地址

server:
  allowed_hosts: []

security:
  local_exec: true
  demo: false

limits:
  worker_max_steps: 30
  task_timeout_s: 600
  watchdog_interval_s: 15
  approval_timeout_s: 1800
  daily_token_budget: 2000000
  task_retry_s: [15, 30, 60]
  task_stall_s: 180
  shutdown_wait_s: 30
  # 同一工作区并行委派上限（IDE 开发助手：同一目录同时最多几条委派线程；超出会提示等前一个完成）
  parallel_delegations_per_workspace: 2
  # 团队调度员巡检：每隔多少秒检查一次任务板（默认 60）；进行中任务多久没更新算停滞（默认 300 秒）
  team_patrol_interval_s: 60
  team_patrol_stall_s: 300
  # 团队子代理单次最长执行时间（秒）
  team_subagent_timeout_s: 1800
  # 团队留言超过多少小时未投递时提醒调度员（默认 2 小时）
  team_inbox_stale_hours: 2
  # 团队任务模型花费超过多少时在群里提醒（货币单位同价格配置，默认 5）
  team_task_cost_warn: 5

memory:
  db: data/osa.db
  inline_messages: 20
  task_log_days: 90
  consolidate_at: "03:00"

embedding:
  provider: ""
  model: ""

pricing:
  currency: "¥"
  usd_rate: 7.1
  peak_hours: ["09:00-12:00", "14:00-18:00"]
  models:
    deepseek-flash:  {cache_hit: [0.04, 0.02], input: [2, 1],   output: [8, 4]}
    deepseek-v4-pro: {cache_hit: [0.30, 0.15], input: [9, 4.5], output: [27, 13.5]}
  images:
    siliconflow:
      Kolors: 0
      Z-Image-Turbo: 0.1
      Qwen-Image: 0.3
      Z-Image: 0.3
  videos: {}

generation:
  recipes: []

triggers: []

mcp_servers: {}

computer:
  enabled: true
  backend: auto
  parallel: 3
  width: 1280
  height: 800
  idle_pause_s: 900
  instabox_template: agent-browser
  instabox_machine: ""
  chrome_path: ""
  host_shell: false
  host_desktop: true
`

/** 密钥环境变量名（osa providers.key_ref 同规则：非字母数字转下划线） */
export function osaKeyRefOf(name: string): string {
  return `LLM_KEY_${name.replace(/\W/g, '_').toUpperCase()}`;
}

/**
 * 读平台密钥存储（yuanx-providers.json 的 apiKeys/providerSecrets）。
 * IDE 模型设置快照不含密钥明文（密钥在平台账户密钥库），桥接时按账户 id 补齐。
 * @param accountId 平台账户 id
 * @returns 密钥明文；未配置返回空串
 */
async function readPlatformApiKey(accountId: string): Promise<string> {
  try {
    const store = await getYuanXProviderStore();
    const secrets = (store.get('providerSecrets') ?? {}) as Record<string, { apiKey?: string }>;
    const secret = secrets[accountId];
    if (secret?.apiKey) {
      return secret.apiKey;
    }
    const apiKeys = (store.get('apiKeys') ?? {}) as Record<string, string>;
    return apiKeys[accountId] ?? '';
  } catch {
    return '';
  }
}

/**
 * 从 IDE 设置快照生成 OSA config 工件（纯函数，可测）。
 * 以上游 config.yaml 全量默认模板为基底（settings::public() 把 config 段原样透传给前端，
 * 缺段会让 OSA UI 引导页崩），把 IDE 提供商投影叠加替换 providers 段；
 * 有可用的默认模型时把 roles 四角色的 provider/model 一并指向它。
 * @param snapshot IDE 设置快照
 * @returns yaml 文本与密钥环境变量
 */
export function buildOsaConfig(snapshot: BridgeSettingsSnapshot | undefined): OsaConfigArtifact {
  /** SA 删除直连导入时写入的排除表（账户 id；被排除的账户不再投影进 config.yaml） */
  const excluded = new Set(snapshot?.osaExcludedProviders ?? []);
  const providers = (snapshot?.models?.providers ?? []).filter(
    (p) => !excluded.has(accountKeyOf(p.id)),
  );
  const entries = (snapshot?.models?.entries ?? []).filter(
    (e) => !excluded.has(accountKeyOf(e.providerId)),
  );
  const defaultModelId = snapshot?.defaultModel ?? '';
  /** 密钥环境变量表（注入子进程用） */
  const keyEnv: Record<string, string> = {};
  /** yaml providers 段（有序对象） */
  const providerLines: string[] = [];
  /** 提供商名 → 代表模型名 */
  const providerModel: Record<string, string> = {};
  /** 已使用的 provider 名（快照里可能有重复 id；不同 id 也可能清洗成同名，都要去重，否则 YAML 重复键会让 osa-server 起不来） */
  const usedNames = new Set<string>();
  /** 快照 providerId → config.yaml 里的 provider 名（roles 引用用） */
  const nameById = new Map<string, string>();
  /** 已投影的快照 providerId（重复条目只取第一条） */
  const seenIds = new Set<string>();

  for (const p of providers) {
    // info 仅桥接 OpenAI 兼容自定义地址；未填 baseURL 的（内置平台账户/OAuth 型）跳过
    const baseURL = p.baseURL?.trim();
    if (!baseURL || !p.id || seenIds.has(p.id)) {
      continue;
    }
    seenIds.add(p.id);
    const rawName = p.id.replace(/\W/g, '-') || 'provider';
    let name = rawName;
    let suffix = 2;
    while (usedNames.has(name)) {
      name = `${rawName}-${suffix}`;
      suffix += 1;
    }
    usedNames.add(name);
    nameById.set(p.id, name);
    providerLines.push(`  ${name}:`);
    providerLines.push(`    title: ${JSON.stringify(p.displayName ?? p.id)}`);
    providerLines.push(`    base_url: ${JSON.stringify(baseURL)}`);
    // info 密钥来源：快照自带（本地型提供商）或宿主预取的平台密钥（keyByAccount）
    const apiKey = p.apiKey || snapshot?.keyByAccount?.[accountKeyOf(p.id)] || '';
    if (apiKey) {
      const keyRef = osaKeyRefOf(name);
      keyEnv[keyRef] = apiKey;
      providerLines.push(`    api_key_env: ${JSON.stringify(keyRef)}`);
    }
    // info 代表模型取该提供商下第一个条目（OSA roles.provider 需配模型名才可用）
    const entry = entries.find((e) => e.providerId === p.id);
    if (entry) {
      providerModel[name] = entry.requestName?.trim() || entry.id;
    }
  }

  /** 默认模型条目（roles 角色用） */
  const defaultEntry = entries.find((e) => e.id === defaultModelId);
  /** 默认条目所属提供商名（已桥接的） */
  const defaultProviderName = defaultEntry ? (nameById.get(defaultEntry.providerId) ?? '') : '';

  // info 有投影提供商时整体替换模板的 providers 段（模板的 deepseek 引用了 DEEPSEEK_API_KEY
  //  环境变量、宿主不注入会让设置页误显示可用的服务）。roles 四角色指向优先级：
  //  IDE 默认模型（已桥接）> 第一个带代表模型的桥接提供商 > 保留模板默认。
  //  providers 段已替换时模板 roles 指的 deepseek 可能已不存在，必须回落到桥接提供商，
  //  否则 OSA 起服即报「模型服务不存在」、引导页要求重配（实机复现过）
  const hasProviders = providerLines.length > 0;
  let yaml = OSA_CONFIG_TEMPLATE;
  if (hasProviders) {
    yaml = replaceYamlSection(yaml, 'providers', ['providers:', ...providerLines].join('\n'));
  }
  const rolesProvider = defaultProviderName || (hasProviders ? Object.keys(providerModel)[0] : '');
  const rolesModel = rolesProvider ? (providerModel[rolesProvider] ?? '') : '';
  if (rolesProvider && rolesModel) {
    const rolesBlock = [
      'roles:',
      `  router:   {provider: ${rolesProvider}, model: ${JSON.stringify(rolesModel)}}`,
      `  worker:   {provider: ${rolesProvider}, model: ${JSON.stringify(rolesModel)}}`,
      `  reviewer: {provider: ${rolesProvider}, model: ${JSON.stringify(rolesModel)}}`,
      `  filter:   {provider: ${rolesProvider}, model: ${JSON.stringify(rolesModel)}}`,
    ].join('\n');
    yaml = replaceYamlSection(yaml, 'roles', rolesBlock);
  }
  return { yaml, keyEnv, providerModel };
}

/**
 * 替换 yaml 文本中某个顶层段（同名 key 起到下一个顶层 key 前）。
 * 模板是受控文本（本文件常量），按行扫描足够可靠。
 * @param yaml 模板文本
 * @param key 顶层段名
 * @param block 替换后的完整段（含 key 行）
 */
function replaceYamlSection(yaml: string, key: string, block: string): string {
  const lines = yaml.split('\n');
  const start = lines.findIndex((l) => l === `${key}:` || l.startsWith(`${key}:`));
  if (start < 0) {
    return yaml;
  }
  let end = start + 1;
  while (end < lines.length && (lines[end].startsWith(' ') || lines[end].trim() === '')) {
    end++;
  }
  return [...lines.slice(0, start), ...block.split('\n'), ...lines.slice(end)].join('\n');
}

/** 桥的运行时单例状态 */
const runtime: {
  /** 当前 config.yaml 落盘路径 */
  configPath: string | null;
  /** 最近一次生成的密钥环境变量 */
  lastKeyEnv: Record<string, string>;
} = { configPath: null, lastKeyEnv: {} };

/**
 * 把生成的配置写到 osa 数据目录（OSA_CONFIG 指向处）。
 * @param dataDir osa 数据目录（userData/osa）
 * @param artifact 生成产物
 * @returns config.yaml 绝对路径
 */
export function writeOsaConfig(dataDir: string, artifact: OsaConfigArtifact): string {
  fs.mkdirSync(dataDir, { recursive: true });
  const configPath = path.join(dataDir, 'config.yaml');
  fs.writeFileSync(configPath, artifact.yaml, 'utf8');
  runtime.configPath = configPath;
  runtime.lastKeyEnv = artifact.keyEnv;
  return configPath;
}

/**
 * 预取快照中全部平台账户的有效密钥（yuanx-providers 密钥库）。
 * @param snapshot IDE 设置快照
 * @returns 账户 id → 密钥明文（只含有密钥的账户）
 */
async function prefetchPlatformKeys(snapshot: BridgeSettingsSnapshot | undefined): Promise<Record<string, string>> {
  const excluded = new Set(snapshot?.osaExcludedProviders ?? []);
  const providers = (snapshot?.models?.providers ?? []).filter(
    (p) => !excluded.has(accountKeyOf(p.id)),
  );
  const keyByAccount: Record<string, string> = {};
  for (const p of providers) {
    if (!p.baseURL?.trim() || p.apiKey) {
      continue;
    }
    const account = accountKeyOf(p.id);
    const key = await readPlatformApiKey(account);
    if (key) {
      keyByAccount[account] = key;
    }
  }
  return keyByAccount;
}

/** SA 网关模式投影的 provider 名（config.yaml providers 段键名） */
const GATEWAY_PROVIDER_NAME = 'super_agent_gateway';

/**
 * 从本地模型网关配置生成 config 工件（SA 网关模式，纯函数）。
 * providers 段只投影网关一个 provider（base_url 指向 127.0.0.1:<端口>/v1，OSA 客户端直接拼
 * chat/completions），密钥沿用 LLM_KEY_<NAME> 环境变量注入机制（yaml 不落明文）；
 * roles 四角色指向用户导入时选的模型（网关按模型名路由到底层供应商）。
 * 不预取任何平台/全局密钥——上游凭据只存在于宿主 aiRuntime，SA 侧只见网关本机 key。
 * @param gateway 启用的本地模型网关配置（主进程直读 electron-store）
 * @param marker SA 导入写入的网关模式标记
 */
export function buildGatewayModeConfig(gateway: LocalModelGatewayConfig, marker: SuperAgentGatewayMarker): OsaConfigArtifact {
  const model = marker.model?.trim() || gateway.providers[0]?.models[0]?.modelId || '';
  const providerLines = [
    `  ${GATEWAY_PROVIDER_NAME}:`,
    `    title: ${JSON.stringify(marker.gatewayName?.trim() || gateway.name || '本地模型网关')}`,
    `    base_url: ${JSON.stringify(`http://127.0.0.1:${gateway.port}/v1`)}`,
    `    api_key_env: ${JSON.stringify(osaKeyRefOf(GATEWAY_PROVIDER_NAME))}`,
  ];
  let yaml = replaceYamlSection(OSA_CONFIG_TEMPLATE, 'providers', ['providers:', ...providerLines].join('\n'));
  if (model) {
    const rolesBlock = [
      'roles:',
      `  router:   {provider: ${GATEWAY_PROVIDER_NAME}, model: ${JSON.stringify(model)}}`,
      `  worker:   {provider: ${GATEWAY_PROVIDER_NAME}, model: ${JSON.stringify(model)}}`,
      `  reviewer: {provider: ${GATEWAY_PROVIDER_NAME}, model: ${JSON.stringify(model)}}`,
      `  filter:   {provider: ${GATEWAY_PROVIDER_NAME}, model: ${JSON.stringify(model)}}`,
    ].join('\n');
    yaml = replaceYamlSection(yaml, 'roles', rolesBlock);
  }
  return {
    yaml,
    keyEnv: { [osaKeyRefOf(GATEWAY_PROVIDER_NAME)]: gateway.apiKey },
    providerModel: { [GATEWAY_PROVIDER_NAME]: model },
  };
}

/**
 * 从 IDE 设置实时快照生成并落盘 config.yaml（含平台密钥预取）。
 * @param dataDir osa 数据目录
 * @returns config.yaml 路径；IDE 设置不可读时返回 null（不阻塞 osa-server 启动）
 */
export async function syncOsaConfigFromIde(dataDir: string): Promise<string | null> {
  try {
    const store = getIdeYunaSettingsStore();
    const snapshot = store.get(StoreStorageKey.IdeYunaSettingsStore) as BridgeSettingsSnapshot | undefined;
    // info SA 网关模式：导入时写了 superAgentGateway 标记且网关仍启用 → providers 只投影本地网关，
    //  跳过平台密钥预取（不读全局 key）。网关被删/停用时回落直连桥接（保 osa-server 可用优先）
    const marker = snapshot?.superAgentGateway;
    if (marker && typeof marker === 'object' && marker.gatewayId) {
      const gateway = loadLocalModelGatewayConfigs().find((g) => g.id === marker.gatewayId && g.enabled);
      if (gateway) {
        return writeOsaConfig(dataDir, buildGatewayModeConfig(gateway, marker));
      }
    }
    const keyByAccount = await prefetchPlatformKeys(snapshot);
    const artifact = buildOsaConfig({ ...snapshot, keyByAccount });
    return writeOsaConfig(dataDir, artifact);
  } catch {
    // info 设置未就绪时跳过本次同步：osa-server 用上一份 config 或走自身引导
    return runtime.configPath;
  }
}

/**
 * 取最近生成的密钥环境变量（osa-server 启动时注入子进程）。
 * @returns key → value 表
 */
export function lastOsaKeyEnv(): Record<string, string> {
  return runtime.lastKeyEnv;
}

/**
 * 取当前 config.yaml 路径（未生成过返回 null）。
 * @returns 路径或 null
 */
export function currentOsaConfigPath(): string | null {
  return runtime.configPath;
}
