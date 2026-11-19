/**
 * proToolRegistryCore — 专业工具注册表核心
 *
 * 口径：所有专业工具默认关闭；启用只代表用户显式允许，
 * 可执行文件必须由配置或环境变量指向真实存在的文件，
 * 本模块只做只读探测，不下载、不安装、不修改系统环境。
 */

import { statSync } from 'node:fs';
import path from 'node:path';
import {
  PRO_TOOL_DEFINITIONS,
  PRO_TOOL_IDS,
  type ProToolDefinition,
  type ProToolId,
} from './proToolDefinitions';

/** 导出工具标识、定义、顺序与定义表 */
export type { ProToolId, ProToolDefinition } from './proToolDefinitions';
export { PRO_TOOL_IDS, PRO_TOOL_DEFINITIONS } from './proToolDefinitions';

/** 环境变量表类型 */
export type ProToolEnvironment = Readonly<Record<string, string | undefined>>;

/** 单个工具配置 */
export interface ProToolConfig {
  /** 是否显式启用 */
  enabled?: boolean;
  /** 配置的可执行文件路径或命令名 */
  executablePath?: string;
}

/** 工具配置表 */
export type ProToolConfigMap = Partial<Record<ProToolId, ProToolConfig>>;

/** 工具运行状态 */
export interface ProToolStatus {
  /** 工具标识 */
  id: ProToolId;
  /** 展示名称 */
  displayName: string;
  /** 功能说明 */
  description: string;
  /** 是否显式启用 */
  enabled: boolean;
  /** 是否探测到可执行文件 */
  available: boolean;
  /** 解析后的可执行文件路径 */
  executablePath: string | null;
  /** 安装提示 */
  installHint: string;
  /** 不可调用原因 */
  unavailableReason: string | null;
}

/** 注册表构造参数 */
export interface ProToolRegistryOptions {
  /** 初始配置 */
  config?: ProToolConfigMap;
  /** 环境变量表（默认 process.env） */
  env?: ProToolEnvironment;
}

/** 复制配置，避免调用方后续修改影响注册表 */
function cloneConfig(config?: ProToolConfigMap): ProToolConfigMap {
  const output: ProToolConfigMap = {};
  for (const id of PRO_TOOL_IDS) {
    const entry = config?.[id];
    if (entry) {
      output[id] = { enabled: entry.enabled, executablePath: entry.executablePath };
    }
  }
  return output;
}

/** 安全探测普通文件 */
function isFile(candidate: string): boolean {
  try {
    return statSync(candidate).isFile();
  } catch {
    return false;
  }
}

/** 读取 PATH 环境变量（兼容大小写写法） */
function readPathValue(env: ProToolEnvironment): string {
  return env.PATH ?? env.Path ?? env.path ?? '';
}

/** 读取 PATHEXT 并剔除需要 shell 才能执行的批处理扩展 */
function readExecutableExtensions(env: ProToolEnvironment): readonly string[] {
  if (process.platform !== 'win32') {
    return [];
  }
  const raw = env.PATHEXT ?? '.EXE;.COM';
  const extensions = raw
    .split(';')
    .map((extension) => extension.trim())
    .filter((extension) => extension.length > 0 && !/\.(cmd|bat)$/i.test(extension));
  return extensions.length > 0 ? extensions : ['.EXE', '.COM'];
}

/** 禁止解析批处理文件，保证后续无 shell 运行器可执行 */
function isShellScriptPath(candidate: string): boolean {
  return /\.(cmd|bat)$/i.test(candidate);
}

/**
 * 专业工具注册表。
 * 状态计算始终基于当前配置、环境变量与真实文件系统。
 */
export class ProToolRegistry {
  /** 当前配置副本 */
  private readonly config: ProToolConfigMap;
  /** 当前环境变量表 */
  private readonly env: ProToolEnvironment;

  /** 创建注册表 */
  constructor(options?: ProToolRegistryOptions) {
    this.config = cloneConfig(options?.config);
    this.env = options?.env ?? process.env;
  }

  /** 获取单个工具定义 */
  getDefinition(id: ProToolId): ProToolDefinition {
    return PRO_TOOL_DEFINITIONS[id];
  }

  /** 获取单个工具状态 */
  getStatus(id: ProToolId): ProToolStatus {
    const definition = PRO_TOOL_DEFINITIONS[id];
    const entry = this.config[id];
    const enabled = entry?.enabled === true;
    const configured = entry?.executablePath?.trim();
    const fromEnv = this.env[definition.envPathKey]?.trim();
    const rawCandidate = configured || fromEnv || null;
    const resolved = rawCandidate ? this.resolveExecutable(rawCandidate) : null;
    const available = resolved !== null;
    let unavailableReason: string | null = null;
    if (!enabled) {
      unavailableReason = `专业工具默认关闭，需显式启用 ${definition.displayName}`;
    } else if (!rawCandidate) {
      unavailableReason = `未配置 ${definition.displayName} 可执行文件；${definition.installHint}`;
    } else if (!resolved) {
      unavailableReason = `配置的可执行文件不存在或不可执行：${rawCandidate}`;
    }
    return {
      id,
      displayName: definition.displayName,
      description: definition.description,
      enabled,
      available,
      executablePath: resolved,
      installHint: definition.installHint,
      unavailableReason,
    };
  }

  /** 获取全部工具状态（固定顺序） */
  listStatuses(): ProToolStatus[] {
    return PRO_TOOL_IDS.map((id) => this.getStatus(id));
  }

  /** 显式启用工具 */
  enable(id: ProToolId): ProToolStatus {
    const entry = this.ensureEntry(id);
    entry.enabled = true;
    return this.getStatus(id);
  }

  /** 显式关闭工具 */
  disable(id: ProToolId): ProToolStatus {
    const entry = this.ensureEntry(id);
    entry.enabled = false;
    return this.getStatus(id);
  }

  /** 设置可执行文件路径，传 null 清除 */
  setExecutable(id: ProToolId, executablePath: string | null): ProToolStatus {
    const entry = this.ensureEntry(id);
    const trimmed = executablePath?.trim();
    entry.executablePath = trimmed ? trimmed : undefined;
    return this.getStatus(id);
  }

  /** 判断工具是否已显式启用 */
  isEnabled(id: ProToolId): boolean {
    return this.config[id]?.enabled === true;
  }

  /** 判断工具是否可立即调用（已启用且可执行文件存在） */
  canInvoke(id: ProToolId): boolean {
    const status = this.getStatus(id);
    return status.enabled && status.available;
  }

  /** 确保配置条目存在 */
  private ensureEntry(id: ProToolId): ProToolConfig {
    const existing = this.config[id];
    if (existing) {
      return existing;
    }
    const created: ProToolConfig = {};
    this.config[id] = created;
    return created;
  }

  /** 解析配置的可执行文件（绝对路径或 PATH 命令名） */
  private resolveExecutable(candidate: string): string | null {
    if (isShellScriptPath(candidate)) {
      return null;
    }
    const looksLikePath = path.isAbsolute(candidate) || candidate.includes('/') || candidate.includes('\\');
    if (looksLikePath) {
      const absolute = path.resolve(candidate);
      return isFile(absolute) ? absolute : null;
    }
    const pathValue = readPathValue(this.env);
    if (!pathValue) {
      return null;
    }
    const extensions = readExecutableExtensions(this.env);
    for (const directory of pathValue.split(path.delimiter)) {
      if (!directory) {
        continue;
      }
      const base = path.join(directory, candidate);
      if (isFile(base)) {
        return base;
      }
      for (const extension of extensions) {
        const withExtension = `${base}${extension}`;
        if (isFile(withExtension)) {
          return withExtension;
        }
      }
    }
    return null;
  }
}

/** 创建专业工具注册表 */
export function createProToolRegistry(options?: ProToolRegistryOptions): ProToolRegistry {
  return new ProToolRegistry(options);
}
