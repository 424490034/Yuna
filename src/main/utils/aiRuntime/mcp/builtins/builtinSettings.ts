// info 内置 MCP Server 全局设置
// info 通过 electron-store 持久化,记录 filesystem 允许目录等参数

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { store } from '../../../nodeServer/store/basicsModel';
import { StoreStorageKey } from '../../../../consts';

// info filesystem 内置 server 设置
export interface FilesystemBuiltinSettings {
  // info 允许访问的根目录列表(空数组使用默认值)
  allowedRoots: string[];
}

// info fetch 内置 server 设置
export interface FetchBuiltinSettings {
  // info 请求超时(毫秒)
  timeoutMs: number;
  // info 最大内容长度(字节)
  maxContentLength: number;
  // info 是否放行内网/本地地址(默认 false;开启后可访问 127.0.0.1 等本机服务,存在 SSRF 风险)
  allowPrivateNetwork: boolean;
}

// info memory 内置 server 设置
export interface MemoryBuiltinSettings {
  // info 知识图谱文件路径(空使用默认值)
  graphFilePath: string;
}

// info Brave Search 设置
export interface BraveSearchBuiltinSettings {
  // info Brave Search API Key
  apiKey: string;
}

// info Dify Knowledge 设置
export interface DifyKnowledgeBuiltinSettings {
  // info Dify API Key
  apiKey: string;
  // info Dify API 地址
  apiHost: string;
}

// info DiDi MCP 设置
export interface DiDiMcpBuiltinSettings {
  // info 滴滴出行 API Key
  apiKey: string;
}

// info 内置 server 全局设置
export interface BuiltinMcpSettings {
  // info 文件系统设置
  filesystem: FilesystemBuiltinSettings;
  // info 网页抓取设置
  fetch: FetchBuiltinSettings;
  // info 记忆设置
  memory: MemoryBuiltinSettings;
  // info Brave 搜索设置
  braveSearch: BraveSearchBuiltinSettings;
  // info Dify 知识库设置
  difyKnowledge: DifyKnowledgeBuiltinSettings;
  // info 滴滴出行设置
  didiMcp: DiDiMcpBuiltinSettings;
  // info 按需启用的内置 server builtinId 列表（autoStart=false 的 server 由用户显式启用）
  onDemandEnabled: string[];
}

/**
 * 收集 Windows 下当前存在的盘符根目录（A:\ ... Z:\）
 * @param existsFn - 存在性探测函数（默认 fs.existsSync，测试可注入）
 * @returns 存在的盘符根目录列表
 */
export function collectWindowsDriveRoots(
  existsFn: (p: string) => boolean = (p) => fs.existsSync(p),
): string[] {
  const roots: string[] = [];
  for (let code = 65; code <= 90; code++) {
    const drive = `${String.fromCharCode(code)}:\\`;
    if (existsFn(drive)) {
      roots.push(drive);
    }
  }
  return roots;
}

/**
 * filesystem 默认允许目录
 * 家目录 + 本机全部存在的盘符根（Windows）或文件系统根（POSIX）：
 * 生产环境 process.cwd() 指向安装目录，仅放开其盘根/家目录会导致
 * 用户工作区位于其他盘时文件读写全被拒（"filesystem MCP 受限"）
 * @returns 允许目录列表
 */
export function defaultFilesystemAllowedRoots(): string[] {
  const roots = new Set<string>([os.homedir()]);
  if (process.platform === 'win32') {
    for (const driveRoot of collectWindowsDriveRoots()) {
      roots.add(driveRoot);
    }
  } else {
    roots.add(path.parse(process.cwd()).root || '/');
  }
  return Array.from(roots);
}

// info 默认设置
export function defaultBuiltinMcpSettings(): BuiltinMcpSettings {
  return {
    filesystem: {
      // info 暂不限制：允许家目录 + 本机全部现存盘符根（覆盖用户工作区所在盘）
      allowedRoots: defaultFilesystemAllowedRoots(),
    },
    fetch: {
      timeoutMs: 30000,
      maxContentLength: 1024 * 1024 * 5,
      allowPrivateNetwork: false,
    },
    memory: {
      graphFilePath: '',
    },
    braveSearch: {
      apiKey: '',
    },
    difyKnowledge: {
      apiKey: '',
      apiHost: '',
    },
    didiMcp: {
      apiKey: '',
    },
    onDemandEnabled: [],
  };
}

// info patch 校验 schema(防止脏字段污染持久层)
const builtinSettingsPatchSchema = z
  .object({
    filesystem: z.object({ allowedRoots: z.array(z.string()) }).optional(),
    fetch: z
      .object({
        timeoutMs: z.number().int().min(5000).max(120000),
        maxContentLength: z.number().int().min(1024),
        // info 可选字段:旧持久化数据无此字段,必填会导致整份存档校验失败回退默认值
        allowPrivateNetwork: z.boolean().optional(),
      })
      .optional(),
    memory: z.object({ graphFilePath: z.string() }).optional(),
    braveSearch: z.object({ apiKey: z.string() }).optional(),
    difyKnowledge: z.object({ apiKey: z.string(), apiHost: z.string() }).optional(),
    didiMcp: z.object({ apiKey: z.string() }).optional(),
    // info 按需启用列表：仅接受字符串数组，非数组时整份 patch 校验失败
    onDemandEnabled: z.array(z.string()).optional(),
  })
  .strict();

// info 深度合并部分 patch 到当前设置(structuredClone 保证深拷贝)
function mergeSettings(
  current: BuiltinMcpSettings,
  patch: Partial<BuiltinMcpSettings>,
): BuiltinMcpSettings {
  const merged: BuiltinMcpSettings = structuredClone(current);
  if (patch.filesystem) {
    Object.assign(merged.filesystem, patch.filesystem);
  }
  if (patch.fetch) {
    Object.assign(merged.fetch, patch.fetch);
  }
  if (patch.memory) {
    Object.assign(merged.memory, patch.memory);
  }
  if (patch.braveSearch) {
    Object.assign(merged.braveSearch, patch.braveSearch);
  }
  if (patch.difyKnowledge) {
    Object.assign(merged.difyKnowledge, patch.difyKnowledge);
  }
  if (patch.didiMcp) {
    Object.assign(merged.didiMcp, patch.didiMcp);
  }
  if (patch.onDemandEnabled) {
    // info 数组整体替换并去重，保持启用顺序稳定
    merged.onDemandEnabled = Array.from(new Set(patch.onDemandEnabled));
  }
  return merged;
}

// info 获取内置 server 全局设置(读取持久化数据时做 schema 校验,防污染)
export function getBuiltinMcpSettings(): BuiltinMcpSettings {
  try {
    const saved = store.get<Record<string, unknown>>(StoreStorageKey.McpBuiltinSettingsStore);
    if (saved && typeof saved === 'object') {
      // info 校验持久化数据结构,非法字段被丢弃
      const parsed = builtinSettingsPatchSchema.safeParse(saved);
      const validPatch = parsed.success ? (parsed.data as Partial<BuiltinMcpSettings>) : {};
      const defaults = defaultBuiltinMcpSettings();
      return mergeSettings(defaults, validPatch);
    }
  } catch {
    // info 读取失败使用默认值
  }
  return defaultBuiltinMcpSettings();
}

// info 保存内置 server 全局设置
function saveBuiltinMcpSettings(settings: BuiltinMcpSettings): void {
  store.set(StoreStorageKey.McpBuiltinSettingsStore, settings);
}

// info 更新内置 server 全局设置(部分 patch,先 schema 校验)
export function updateBuiltinMcpSettings(patch: Record<string, unknown>): BuiltinMcpSettings {
  const parsed = builtinSettingsPatchSchema.safeParse(patch);
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`内置设置参数非法: ${message}`);
  }
  const current = getBuiltinMcpSettings();
  const merged = mergeSettings(current, parsed.data as Partial<BuiltinMcpSettings>);
  saveBuiltinMcpSettings(merged);
  return merged;
}

// info 重置为默认设置
export function resetBuiltinMcpSettings(): BuiltinMcpSettings {
  const defaults = defaultBuiltinMcpSettings();
  saveBuiltinMcpSettings(defaults);
  return defaults;
}

// info 判断按需内置 server 是否被用户显式启用
export function isOnDemandBuiltinEnabled(builtinId: string | undefined): boolean {
  if (!builtinId) {
    return false;
  }
  return getBuiltinMcpSettings().onDemandEnabled.includes(builtinId);
}

// info 设置按需内置 server 启用状态（写入持久化设置）
export function setOnDemandBuiltinEnabled(
  builtinId: string,
  enabled: boolean,
): BuiltinMcpSettings {
  const current = getBuiltinMcpSettings();
  const next = enabled
    ? Array.from(new Set([...current.onDemandEnabled, builtinId]))
    : current.onDemandEnabled.filter((id) => id !== builtinId);
  return updateBuiltinMcpSettings({ onDemandEnabled: next });
}

// info 判断内置 server 是否应在会话中挂载（autoStart 或用户显式启用）
export function isBuiltinServerEnabled(builtinId: string | undefined, autoStart: boolean): boolean {
  return autoStart || isOnDemandBuiltinEnabled(builtinId);
}

