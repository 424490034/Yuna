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

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';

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
  models?: {
    providers?: BridgeProviderSnapshot[];
    entries?: BridgeModelEntrySnapshot[];
  };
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

/** 密钥环境变量名（osa providers.key_ref 同规则：非字母数字转下划线） */
export function osaKeyRefOf(name: string): string {
  return `LLM_KEY_${name.replace(/\W/g, '_').toUpperCase()}`;
}

/**
 * 从 IDE 设置快照生成 OSA config 工件（纯函数，可测）。
 * 无可用提供商时返回空 providers（osa-server 侧走引导流程，不阻塞启动）。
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
    // info osa 的 preset 缺省即 OpenAI 兼容；不写 preset 字段，行为一致
    if (p.apiKey) {
      const keyRef = osaKeyRefOf(name);
      keyEnv[keyRef] = p.apiKey;
      providerLines.push(`    api_key_env: ${JSON.stringify(keyRef)}`);
    }
    // info 代表模型取该提供商下第一个条目（OSA roles.provider 需配模型名才可用）
    const entry = entries.find((e) => e.providerId === p.id);
    if (entry) {
      providerModel[name] = entry.requestName?.trim() || entry.id;
    }
  }

  /** 默认模型条目（router 角色用） */
  const defaultEntry = entries.find((e) => e.id === defaultModelId);
  /** 默认条目所属提供商名（已桥接的） */
  const defaultProviderName = defaultEntry
    ? (providers.find((p) => p.id === defaultEntry.providerId && p.baseURL?.trim())?.id ?? '').replace(/\W/g, '-')
    : '';

  const lines: string[] = [];
  lines.push('# 由 yuan-platform osaConfigBridge 生成：IDE 模型设置的单向投影。');
  lines.push('# 本文件可在 OSA 设置页覆盖（UI 层改动优先于此基底）；不要手工编辑。');
  if (providerLines.length > 0) {
    lines.push('providers:');
    lines.push(...providerLines);
  }
  if (defaultProviderName && defaultEntry) {
    lines.push('roles:');
    lines.push('  router:');
    lines.push(`    provider: ${defaultProviderName}`);
    lines.push(`    model: ${JSON.stringify(providerModel[defaultProviderName] ?? '')}`);
  }
  return { yaml: `${lines.join('\n')}\n`, keyEnv, providerModel };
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
 * 从 IDE 设置实时快照生成并落盘 config.yaml。
 * @param dataDir osa 数据目录
 * @returns config.yaml 路径；IDE 设置不可读时返回 null（不阻塞 osa-server 启动）
 */
export function syncOsaConfigFromIde(dataDir: string): string | null {
  try {
    const store = getIdeYunaSettingsStore();
    const snapshot = store.get(StoreStorageKey.IdeYunaSettingsStore) as BridgeSettingsSnapshot | undefined;
    const artifact = buildOsaConfig(snapshot);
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
