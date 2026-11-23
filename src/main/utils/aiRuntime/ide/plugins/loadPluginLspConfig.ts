/**
 * loadPluginLspConfig — 插件 LSP 声明加载（`.lsp.json` + 清单 `lspServers`）
 *
 * 关键行为：
 *   1. `.lsp.json`（根目录或 .claude-plugin 内）与清单 lspServers（字符串路径或内联对象）合并加载
 *   2. `${YUNA_PLUGIN_ROOT}` / `${CLAUDE_PLUGIN_ROOT}` 及其他 ${VAR} 占位符展开（双品牌兼容）
 *   3. validatePathWithinPlugin 防路径穿越（声明路径禁止逃逸插件目录）
 *   4. settings.lsp.servers 迁移兼容（scopedServersFromSettingsLsp）
 */
import * as fs from 'node:fs';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import type { LspServerConfig, ScopedLspServerConfig } from './pluginLspTypes';
import {
  readYunaPluginInstallMetaSync,
  resolvePluginLspConfigPathSync,
  resolvePluginManifestPathSync,
} from './pluginFs';

/** 常见扩展名 → 语言推断表（settings 迁移时补全映射用） */
const GUESS_LANG: Record<string, string> = {
  '.ts': 'typescript',
  '.tsx': 'typescriptreact',
  '.js': 'javascript',
  '.jsx': 'javascriptreact',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.py': 'python',
  '.pyi': 'python',
  '.go': 'go',
  '.rs': 'rust',
};

/** 插件清单中与 LSP 相关的字段（宽松解析） */
interface LspPluginManifest {
  name?: string;
  disabled?: boolean;
  lspServers?: string | Record<string, unknown> | Array<string | Record<string, unknown>>;
}

/** 规范化扩展名（补点 + 小写） */
function normalizeExt(raw: string): string {
  const t = String(raw).trim().toLowerCase();
  return t.startsWith('.') ? t : `.${t}`;
}

/**
 * 与生态 `validatePathWithinPlugin` 一致：禁止声明路径穿越插件目录
 * @returns 规范化后的绝对路径；越界返回 null
 */
export function validatePathWithinPlugin(pluginPath: string, relativePath: string): string | null {
  const resolvedPluginPath = path.resolve(pluginPath);
  const resolvedFilePath = path.resolve(pluginPath, relativePath);
  const rel = path.relative(resolvedPluginPath, resolvedFilePath);
  if (rel.startsWith('..') || path.resolve(rel) === rel) {
    return null;
  }
  return resolvedFilePath;
}

/** 展开字符串中的 ${VAR} 占位符（插件根双品牌 + 环境） */
function expandEnvPlaceholdersInString(value: string, env: Record<string, string | undefined>): string {
  return value.replace(/\$\{([^}]+)\}/g, (_m, key: string) => {
    const k = String(key).trim();
    if (k === 'YUNA_PLUGIN_ROOT' || k === 'CLAUDE_PLUGIN_ROOT') {
      return env.YUNA_PLUGIN_ROOT ?? env.CLAUDE_PLUGIN_ROOT ?? '';
    }
    const v = env[k] ?? process.env[k];
    return v ?? '';
  });
}

/** 展开 LSP 配置内全部占位符（command/args/env/workspaceFolder/cwdRelative） */
function resolveLspConfigPlaceholders(cfg: LspServerConfig, pluginRoot: string): LspServerConfig {
  const baseEnv: Record<string, string | undefined> = {
    ...process.env,
    YUNA_PLUGIN_ROOT: pluginRoot,
    CLAUDE_PLUGIN_ROOT: pluginRoot,
  };
  const next: LspServerConfig = { ...cfg, command: expandEnvPlaceholdersInString(cfg.command, baseEnv) };
  if (next.args?.length) {
    next.args = next.args.map((a) => expandEnvPlaceholdersInString(a, baseEnv));
  }
  const mergedEnv: Record<string, string> = {
    YUNA_PLUGIN_ROOT: pluginRoot,
    CLAUDE_PLUGIN_ROOT: pluginRoot,
  };
  if (cfg.env) {
    for (const [k, v] of Object.entries(cfg.env)) {
      mergedEnv[k] = expandEnvPlaceholdersInString(String(v), { ...baseEnv, ...mergedEnv });
    }
  }
  next.env = Object.keys(mergedEnv).length ? mergedEnv : undefined;
  if (next.workspaceFolder) {
    next.workspaceFolder = expandEnvPlaceholdersInString(next.workspaceFolder, { ...baseEnv, ...next.env });
  }
  if (next.cwdRelative) {
    next.cwdRelative = expandEnvPlaceholdersInString(next.cwdRelative, { ...baseEnv, ...next.env });
  }
  return next;
}

/** 校验单条 LSP 配置（缺 command/映射为空/含空格命令/不支持传输均拒绝） */
function validateServerConfig(raw: unknown): LspServerConfig | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const o = raw as Record<string, unknown>;
  const command = typeof o.command === 'string' ? o.command.trim() : '';
  if (!command) {
    return null;
  }
  if (command.includes(' ') && !command.startsWith('/') && !/^[A-Za-z]:\\/.test(command)) {
    return null;
  }
  const transport = o.transport;
  if (transport !== undefined && transport !== 'stdio' && transport !== 'socket') {
    return null;
  }
  if (transport === 'socket') {
    return null;
  }
  const etm = o.extensionToLanguage;
  if (!etm || typeof etm !== 'object' || Array.isArray(etm)) {
    return null;
  }
  const extensionToLanguage: Record<string, string> = {};
  for (const [k, v] of Object.entries(etm as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim()) {
      extensionToLanguage[normalizeExt(k)] = v.trim();
    }
  }
  if (Object.keys(extensionToLanguage).length === 0) {
    return null;
  }
  let args: string[] | undefined;
  if (o.args !== undefined) {
    if (!Array.isArray(o.args)) {
      return null;
    }
    args = o.args.map((a) => String(a));
  }
  let env: Record<string, string> | undefined;
  if (o.env !== undefined && o.env && typeof o.env === 'object' && !Array.isArray(o.env)) {
    env = {};
    for (const [k, v] of Object.entries(o.env as Record<string, unknown>)) {
      env[k] = String(v);
    }
  }
  const workspaceFolder = typeof o.workspaceFolder === 'string' ? o.workspaceFolder : undefined;
  const cwdRelative = typeof o.cwdRelative === 'string' ? o.cwdRelative : undefined;
  // info 项目根标记仅接受非空字符串数组；空数组视为未声明
  const rootMarkers = Array.isArray(o.rootMarkers)
    ? o.rootMarkers
        .filter((marker): marker is string => typeof marker === 'string' && marker.trim().length > 0)
        .map((marker) => marker.trim())
    : [];
  // info settings 仅接受普通对象，数组与其他形态忽略
  const settings =
    o.settings && typeof o.settings === 'object' && !Array.isArray(o.settings)
      ? (o.settings as Record<string, unknown>)
      : undefined;
  return {
    command,
    args,
    extensionToLanguage,
    transport: 'stdio' as const,
    env,
    workspaceFolder,
    cwdRelative,
    settings,
    ...(o.isLinter === true ? { isLinter: true } : {}),
    ...(typeof o.requestTimeoutMs === 'number' && o.requestTimeoutMs > 0
      ? { requestTimeoutMs: o.requestTimeoutMs }
      : {}),
    ...(rootMarkers.length > 0 ? { rootMarkers } : {}),
  };
}

/** 解析 JSON 文本为对象（非法返回 null） */
function parseJsonRecord(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 对象逐条校验转为 server 映射 */
function recordToServers(record: Record<string, unknown>): Record<string, LspServerConfig> {
  const out: Record<string, LspServerConfig> = {};
  for (const [name, val] of Object.entries(record)) {
    const cfg = validateServerConfig(val);
    if (cfg) out[name] = cfg;
  }
  return out;
}

/** 读取单个 .lsp.json（缺失/损坏返回空表） */
async function readLspJsonFile(filePath: string): Promise<Record<string, LspServerConfig>> {
  try {
    const raw = await readFile(filePath, 'utf8');
    const rec = parseJsonRecord(raw);
    if (!rec) return {};
    return recordToServers(rec);
  } catch {
    return {};
  }
}

/** 从清单 lspServers 声明加载（字符串路径校验穿越 + 内联对象直读） */
async function loadLspServersFromManifest(
  declaration: NonNullable<LspPluginManifest['lspServers']>,
  pluginPath: string,
): Promise<Record<string, LspServerConfig>> {
  const servers: Record<string, LspServerConfig> = {};
  const declarations = Array.isArray(declaration) ? declaration : [declaration];
  for (const decl of declarations) {
    if (typeof decl === 'string') {
      const validatedPath = validatePathWithinPlugin(pluginPath, decl);
      if (!validatedPath) {
        continue;
      }
      Object.assign(servers, await readLspJsonFile(validatedPath));
    } else if (decl && typeof decl === 'object' && !Array.isArray(decl)) {
      Object.assign(servers, recordToServers(decl as Record<string, unknown>));
    }
  }
  return servers;
}

/** 为插件 server 名补充 scoped 前缀与来源（plugin:<name>:<server>） */
export function addPluginScopeToLspServers(
  servers: Record<string, LspServerConfig>,
  pluginName: string,
): Record<string, ScopedLspServerConfig> {
  const scoped: Record<string, ScopedLspServerConfig> = {};
  for (const [name, config] of Object.entries(servers)) {
    const scopedName = `plugin:${pluginName}:${name}`;
    scoped[scopedName] = {
      ...config,
      scope: 'dynamic',
      source: pluginName,
    };
  }
  return scoped;
}

/** 从插件目录加载 LSP 声明（`.lsp.json` + 清单 lspServers；pluginName 保留 API 兼容） */
export async function loadPluginLspFromDirectory(pluginPath: string, _pluginName: string): Promise<Record<string, LspServerConfig>> {
  const servers: Record<string, LspServerConfig> = {};

  const lspJsonPath = resolvePluginLspConfigPathSync(pluginPath);
  if (lspJsonPath) {
    Object.assign(servers, await readLspJsonFile(lspJsonPath));
  }

  const manifestPath = resolvePluginManifestPathSync(pluginPath);
  if (manifestPath) {
    const manifest = await readManifestForLsp(manifestPath);
    if (manifest?.lspServers) {
      Object.assign(servers, await loadLspServersFromManifest(manifest.lspServers, pluginPath));
    }
  }

  return servers;
}

/** 读取清单 JSON（损坏返回 null） */
async function readManifestForLsp(manifestPath: string): Promise<LspPluginManifest | null> {
  try {
    const mraw = await readFile(manifestPath, 'utf8');
    const parsed = JSON.parse(mraw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as LspPluginManifest;
    }
    return null;
  } catch {
    return null;
  }
}

/** 发现插件根下全部候选插件目录（含清单或 LSP 声明） */
export async function discoverPluginSubdirs(pluginsRoot: string): Promise<string[]> {
  if (!pluginsRoot || !fs.existsSync(pluginsRoot)) return [];
  const names = await fs.promises.readdir(pluginsRoot, { withFileTypes: true });
  const dirs: string[] = [];
  for (const ent of names) {
    if (!ent.isDirectory()) continue;
    const full = path.join(pluginsRoot, ent.name);
    const hasLsp = Boolean(resolvePluginLspConfigPathSync(full));
    const hasManifest = Boolean(resolvePluginManifestPathSync(full));
    if (hasLsp || hasManifest) dirs.push(full);
  }
  dirs.sort((a, b) => path.basename(a).localeCompare(path.basename(b)));
  return dirs;
}

/** 加载单插件目录的 scoped LSP 配置（占位符已展开；停用插件返回空表） */
export async function loadScopedServersForPluginDir(pluginDir: string): Promise<Record<string, ScopedLspServerConfig>> {
  const folderName = path.basename(pluginDir);
  let manifestName = folderName;
  const installMeta = readYunaPluginInstallMetaSync(pluginDir);
  if (installMeta?.disabled === true) {
    return {};
  }
  const manifestPath = resolvePluginManifestPathSync(pluginDir);
  if (manifestPath) {
    const parsed = await readManifestForLsp(manifestPath);
    if (parsed?.disabled === true) {
      return {};
    }
    if (parsed?.name && typeof parsed.name === 'string' && parsed.name.trim()) {
      manifestName = parsed.name.trim();
    }
  }

  const rawServers = await loadPluginLspFromDirectory(pluginDir, manifestName);
  const resolved: Record<string, LspServerConfig> = {};
  for (const [n, cfg] of Object.entries(rawServers)) {
    resolved[n] = resolveLspConfigPlaceholders(cfg, path.resolve(pluginDir));
  }
  return addPluginScopeToLspServers(resolved, manifestName);
}

/** settings.lsp.servers 的单条旧结构（迁移/兼容输入） */
export type LegacySettingsLspServer = {
  id: string;
  command: string;
  args?: string[];
  extensions?: string[];
  extensionToLanguage?: Record<string, string>;
  cwd?: string;
  isLinter?: boolean;
};

/** 将 settings.lsp.servers 转为与插件同形的 scoped 配置（迁移/兼容层） */
export function scopedServersFromSettingsLsp(servers: LegacySettingsLspServer[] | undefined): Record<string, ScopedLspServerConfig> {
  const out: Record<string, ScopedLspServerConfig> = {};
  if (!servers?.length) return out;
  for (const srv of servers) {
    const id = String(srv.id ?? '').trim();
    if (!id || !String(srv.command ?? '').trim()) continue;
    const command = String(srv.command).trim();
    const extensionToLanguage: Record<string, string> = {};
    for (const [k, v] of Object.entries(srv.extensionToLanguage ?? {})) {
      if (typeof v === 'string' && v.trim()) extensionToLanguage[normalizeExt(k)] = v.trim();
    }
    for (const raw of srv.extensions ?? []) {
      const ext = normalizeExt(String(raw));
      if (!extensionToLanguage[ext]) {
        extensionToLanguage[ext] = GUESS_LANG[ext] ?? 'plaintext';
      }
    }
    if (Object.keys(extensionToLanguage).length === 0) continue;
    const scopedName = `plugin:settings:${id}`;
    out[scopedName] = {
      command,
      args: Array.isArray(srv.args) ? srv.args.map((a) => String(a)) : undefined,
      extensionToLanguage,
      cwdRelative: typeof srv.cwd === 'string' ? srv.cwd.trim() : undefined,
      scope: 'settings',
      source: 'settings.json',
      ...(srv.isLinter === true ? { isLinter: true } : {}),
    };
  }
  return out;
}
