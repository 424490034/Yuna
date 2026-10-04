// info DSH 可选官方插件管理
// info 机制：白名单登记（构建期预打包产物，composition fail-closed 校验）+ userData JSON 启停表
// info 白名单扩充路径：packages/dsh-bridge/src/runtimeEntries.ts 增条目 → pnpm build（dsh-bridge）重打包
// info 当前白名单仅登记依赖树完整（实现包齐备）且 yuan 基础 composition 未启用的条目；
// info 依赖树缺实现包的候选（dsh-tool-jobs 缺 dsh-jobs-local 等）不登记，避免运行时加载失败

import { app } from 'electron';
import { join } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import type { DshRuntimeEntrySpecifier } from '@yuan-platform/dsh-bridge';

// info 可选官方插件条目（id 即 composition entry id，specifier 必须已在 runtimeEntries 白名单）
export interface DshOptionalPluginEntry {
  // info 插件标识（启停表键 + composition entry id）
  id: string;
  // info 预打包运行时条目标识符（runtimeEntries 键）
  specifier: DshRuntimeEntrySpecifier;
  // info 展示名
  name: string;
  // info 描述
  description: string;
  // info composition entry config（固定值；可选项不做用户级配置面）
  config?: Record<string, unknown>;
}

// info 可选官方插件白名单（空 = 机制管道就绪、暂无开放条目；扩充须同步 runtimeEntries 重打包）
const OPTIONAL_PLUGIN_CATALOG: readonly DshOptionalPluginEntry[] = [];

// info 启停表文件名（userData/dsh/optional-plugins.json）
const OPTIONAL_PLUGINS_FILE = 'optional-plugins.json';

// info 启停表结构（id → enabled；缺省条目默认停用）
interface OptionalPluginsDocument {
  enabled: Record<string, boolean>;
}

// info 启停表缓存（进程内单读）
let cache: OptionalPluginsDocument | null = null;

// info 启停表路径
function optionalPluginsFilePath(): string {
  return join(app.getPath('userData'), 'dsh', OPTIONAL_PLUGINS_FILE);
}

// info 读取启停表（缺失/损坏降级空表）
async function loadDocument(): Promise<OptionalPluginsDocument> {
  if (cache) return cache;
  try {
    const raw = await readFile(optionalPluginsFilePath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<OptionalPluginsDocument>;
    cache = {
      enabled: parsed?.enabled && typeof parsed.enabled === 'object' ? parsed.enabled : {},
    };
  } catch {
    cache = { enabled: {} };
  }
  return cache;
}

// info 列出可选官方插件（白名单 + 启用状态）
export async function listDshOptionalPlugins(): Promise<Array<DshOptionalPluginEntry & { enabled: boolean }>> {
  const doc = await loadDocument();
  return OPTIONAL_PLUGIN_CATALOG.map((entry) => ({
    ...entry,
    enabled: doc.enabled[entry.id] === true,
  }));
}

/**
 * 读取当前启用插件的有效条目（composition 合并用）
 * @returns 白名单内且启用的插件条目（无配置块的字段剔除）
 */
export async function getEnabledDshOptionalPluginEntries(): Promise<DshOptionalPluginEntry[]> {
  const doc = await loadDocument();
  return OPTIONAL_PLUGIN_CATALOG.filter((entry) => doc.enabled[entry.id] === true).map((entry) => ({
    id: entry.id,
    specifier: entry.specifier,
    name: entry.name,
    description: entry.description,
    ...(entry.config ? { config: entry.config } : {}),
  }));
}

// info 设置单个插件启停（写表 + 失效缓存）
export async function setDshOptionalPluginEnabled(id: string, enabled: boolean): Promise<void> {
  const doc = await loadDocument();
  if (enabled) {
    doc.enabled[id] = true;
  } else {
    delete doc.enabled[id];
  }
  const filePath = optionalPluginsFilePath();
  await mkdir(join(filePath, '..'), { recursive: true });
  await writeFile(filePath, JSON.stringify(doc, null, 2), 'utf8');
  cache = doc;
}
