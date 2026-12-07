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

/** IDE 设置快照最小形状（桥接读取用） */
interface BridgeSettingsSnapshot {
  defaultModel?: string;
  /** 平台账户密钥表（宿主预取注入；key = 账户 id，即快照 providerId 去 ocp-/oc- 前缀） */
  keyByAccount?: Record<string, string>;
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
  const providers = snapshot?.models?.providers ?? [];
  const entries = snapshot?.models?.entries ?? [];
  const defaultModelId = snapshot?.defaultModel ?? '';
  /** 密钥环境变量表（注入子进程用） */
  const keyEnv: Record<string, string> = {};
  /** yaml providers 段（有序对象） */
  const providerLines: string[] = [];
  /** 提供商名 → 代表模型名 */
  const providerModel: Record<string, string> = {};

  for (const p of providers) {
    // info 仅桥接 OpenAI 兼容自定义地址；未填 baseURL 的（内置平台账户/OAuth 型）跳过
    const baseURL = p.baseURL?.trim();
    if (!baseURL) {
      continue;
    }
    const name = p.id.replace(/\W/g, '-');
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
  const defaultProviderName = defaultEntry
    ? (providers.find((p) => p.id === defaultEntry.providerId && p.baseURL?.trim())?.id ?? '').replace(/\W/g, '-')
    : '';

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
  const providers = snapshot?.models?.providers ?? [];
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

/**
 * 从 IDE 设置实时快照生成并落盘 config.yaml（含平台密钥预取）。
 * @param dataDir osa 数据目录
 * @returns config.yaml 路径；IDE 设置不可读时返回 null（不阻塞 osa-server 启动）
 */
export async function syncOsaConfigFromIde(dataDir: string): Promise<string | null> {
  try {
    const store = getIdeYunaSettingsStore();
    const snapshot = store.get(StoreStorageKey.IdeYunaSettingsStore) as BridgeSettingsSnapshot | undefined;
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
