/**
 * DAP 适配器配置源与选择
 *
 * 口径：
 * - 内置清单为基线，按「用户目录 → 环境变量文件 → 工作区」覆盖；
 * - 支持 `dap.json` / `.dap.json`，结构为 `{ adapters: {...} }` 或适配器映射；
 * - 启动选择按扩展名、项目根标记与命令可用性排序；
 * - attach 支持按端口匹配附加默认值。
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import {
  DAP_ADAPTERS,
  resolveExecutable,
  type DapAdapterDefinition,
} from './dapAdapters';
import {
  defaultExecutableNameOf,
  defaultProbeV8Inspector,
  runtimeAdapterForPid,
  type DapExecutableNameResolver,
  type DapV8InspectorProbe,
} from './dapTargetProbeCore';

/** 用户数据插件根（由宿主注入；避免配置层依赖 electron） */
let userPluginsRoot = '';

/** 设置用户数据插件根 */
export function setDapUserPluginsRoot(root: string): void {
  userPluginsRoot = root.trim();
}

/** 配置源文件（按优先级从低到高） */
export function dapConfigFilePaths(cwd: string): string[] {
  const filenames = ['dap.json', '.dap.json', 'dap.yaml', '.dap.yaml', 'dap.yml', '.dap.yml'];
  const paths: string[] = [];
  const addDir = (dir: string): void => {
    for (const filename of filenames) {
      paths.push(path.join(dir, filename));
    }
  };
  // info 用户级（低优先级）：家目录、工具配置目录
  addDir(os.homedir());
  for (const name of ['.yuna', '.claude', '.codex', '.gemini']) {
    addDir(path.join(os.homedir(), name));
  }
  // info 插件级：用户插件根与工作区插件子目录
  const addPluginRoots = (base: string): void => {
    try {
      for (const entry of readdirSync(base, { withFileTypes: true })) {
        if (entry.isDirectory() && !entry.name.startsWith('.')) {
          addDir(path.join(base, entry.name));
        }
      }
    } catch {
      // info 插件目录不存在时跳过
    }
  };
  addPluginRoots(path.join(os.homedir(), '.yuna', 'plugins'));
  if (userPluginsRoot) {
    addPluginRoots(userPluginsRoot);
  }
  addPluginRoots(path.join(cwd, '.yuna', 'plugins'));
  // info 项目级：项目配置目录高于用户级
  for (const name of ['.yuna', '.claude', '.codex', '.gemini']) {
    addDir(path.join(cwd, name));
  }
  addDir(cwd);
  const envPath = process.env.YUNA_DAP_CONFIG?.trim();
  if (envPath) {
    paths.push(path.resolve(cwd, envPath));
  }
  return paths;
}

/** 解析 JSON 或 YAML 配置 */
export function parseDapConfigFile(file: string): unknown {
  const content = readFileSync(file, 'utf8');
  if (file.endsWith('.yaml') || file.endsWith('.yml')) {
    return parseYaml(content) as unknown;
  }
  return JSON.parse(content) as unknown;
}

/** 归一化字符串数组 */
function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.length > 0)
    : [];
}

/** 归一化对象 */
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

/** 归一化单个适配器 */
function normalizeAdapter(name: string, raw: unknown): DapAdapterDefinition | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const value = raw as Record<string, unknown>;
  if (typeof value.command !== 'string' || !value.command.trim()) {
    return null;
  }
  const connectMode =
    value.connectMode === 'socket' || value.connectMode === 'tcp'
      ? ('socket' as const)
      : undefined;
  return {
    id: name,
    command: value.command.trim(),
    args: stringArray(value.args),
    fileTypes: stringArray(value.fileTypes).map((item) => item.toLowerCase()),
    rootMarkers: stringArray(value.rootMarkers),
    launchDefaults: record(value.launchDefaults),
    attachDefaults: record(value.attachDefaults),
    acceptsDirectoryProgram: value.acceptsDirectoryProgram === true,
    ...(connectMode ? { transport: connectMode } : {}),
    ...(typeof value.supportsConnectionReuse === 'boolean'
      ? { supportsConnectionReuse: value.supportsConnectionReuse }
      : {}),
  };
}

/** 合并适配器（后写覆盖，默认参数深合并） */
function mergeAdapters(
  base: Map<string, DapAdapterDefinition>,
  raw: unknown,
): void {
  if (!raw || typeof raw !== 'object') {
    return;
  }
  const container = raw as Record<string, unknown>;
  const adapters =
    container.adapters && typeof container.adapters === 'object'
      ? (container.adapters as Record<string, unknown>)
      : container;
  for (const [name, value] of Object.entries(adapters)) {
    const existing = base.get(name);
    const incoming = normalizeAdapter(name, value);
    if (!incoming) {
      continue;
    }
    if (!existing) {
      base.set(name, incoming);
      continue;
    }
    base.set(name, {
      ...existing,
      ...incoming,
      launchDefaults: { ...(existing.launchDefaults ?? {}), ...(incoming.launchDefaults ?? {}) },
      attachDefaults: { ...(existing.attachDefaults ?? {}), ...(incoming.attachDefaults ?? {}) },
      args: incoming.args.length > 0 ? incoming.args : existing.args,
      fileTypes: incoming.fileTypes.length > 0 ? incoming.fileTypes : existing.fileTypes,
      rootMarkers:
        incoming.rootMarkers.length > 0 ? incoming.rootMarkers : existing.rootMarkers,
    });
  }
}

/**
 * 定位 js-debug 的 dapDebugServer.js
 *
 * @param cwd 工作目录
 * @returns 服务端脚本路径；未找到返回 null
 */
function resolveJsDebugServerPath(cwd: string): string | null {
  const dataHome = process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local', 'share');
  const configured = process.env.JS_DEBUG_DAP_SERVER?.trim();
  const candidates = [
    ...(configured ? [path.resolve(cwd, configured)] : []),
    path.join(
      dataHome,
      'nvim',
      'mason',
      'packages',
      'js-debug-adapter',
      'js-debug',
      'src',
      'dapDebugServer.js',
    ),
    path.join(os.homedir(), '.local', 'opt', 'js-debug', 'src', 'dapDebugServer.js'),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

/**
 * 加载适配器配置
 *
 * @param cwd 工作目录
 * @returns 适配器映射
 */
export function loadDapAdapterConfigs(
  cwd: string,
): Map<string, DapAdapterDefinition> {
  const adapters = new Map(DAP_ADAPTERS.map((adapter) => [adapter.id, { ...adapter }]));
  for (const file of dapConfigFilePaths(cwd)) {
    if (!existsSync(file)) {
      continue;
    }
    try {
      mergeAdapters(adapters, parseDapConfigFile(file));
    } catch {
      // info 配置损坏时跳过，保留上一优先级结果
    }
  }
  // info js-debug 优先使用本地 dapDebugServer.js（按常见安装位置依次探测）
  const jsDebug = adapters.get('js-debug-adapter');
  if (jsDebug && jsDebug.command === 'js-debug-adapter') {
    const server = resolveJsDebugServerPath(cwd);
    if (server) {
      adapters.set('js-debug-adapter', {
        ...jsDebug,
        command: process.execPath,
        args: [server, '${port}', '127.0.0.1'],
        transport: 'socket',
      });
    }
  }
  return adapters;
}

/** 程序所在目录（目录目标取自身） */
function programDir(program: string, isDirectory: boolean): string {
  return isDirectory ? program : path.dirname(program);
}

/** 向上查找根标记 */
function findRootDir(startDir: string, markers: readonly string[]): string | null {
  if (markers.length === 0) {
    return null;
  }
  let dir = startDir;
  for (;;) {
    if (markers.some((marker) => existsSync(path.join(dir, marker)))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
}

/** 启动选择结论 */
export type DapLaunchSelection =
  | { kind: 'adapter'; adapter: DapAdapterDefinition; commandPath: string }
  | { kind: 'unavailable'; adapter: DapAdapterDefinition; command: string }
  | { kind: 'none' };

/**
 * 选择启动适配器
 *
 * @param input 选择输入
 * @returns 选择结论
 */
export function selectLaunchAdapter(input: {
  program: string;
  cwd: string;
  adapterId?: string;
  configs: Map<string, DapAdapterDefinition>;
}): DapLaunchSelection {
  const absolute = path.isAbsolute(input.program)
    ? input.program
    : path.resolve(input.cwd, input.program);
  const stat = (() => {
    try {
      return statSync(absolute);
    } catch {
      return null;
    }
  })();
  const extension = path.extname(absolute).toLowerCase();
  const isDirectory = stat?.isDirectory() === true;
  const startDir = programDir(absolute, isDirectory);
  const all = [...input.configs.values()];
  const explicit = input.adapterId ? input.configs.get(input.adapterId) : undefined;
  const candidates = explicit
    ? [explicit]
    : all.filter((adapter) =>
        isDirectory
          ? adapter.acceptsDirectoryProgram === true
          : extension
            ? adapter.fileTypes.includes(extension)
            : true,
      );
  if (candidates.length === 0 && !extension) {
    // info 无扩展名目标：优先 C/C++ 调试器
    candidates.push(...all.filter((adapter) => ['gdb', 'lldb-dap'].includes(adapter.id)));
  }
  const ranked = candidates
    .map((adapter) => {
      const root = findRootDir(startDir, adapter.rootMarkers);
      const commandPath = resolveExecutable(adapter.command);
      return { adapter, root, commandPath };
    })
    .sort((left, right) => {
      const leftRoot = left.root ? 0 : 1;
      const rightRoot = right.root ? 0 : 1;
      if (leftRoot !== rightRoot) {
        return leftRoot - rightRoot;
      }
      return (left.commandPath ? 0 : 1) - (right.commandPath ? 0 : 1);
    });
  const best = ranked[0];
  if (!best) {
    return { kind: 'none' };
  }
  if (!best.commandPath) {
    return { kind: 'unavailable', adapter: best.adapter, command: best.adapter.command };
  }
  return { kind: 'adapter', adapter: best.adapter, commandPath: best.commandPath };
}

/** 适配器定义 → 选择结论（命令不可用时返回 unavailable） */
function selectionOf(adapter: DapAdapterDefinition): DapLaunchSelection {
  const commandPath = resolveExecutable(adapter.command);
  return commandPath
    ? { kind: 'adapter', adapter, commandPath }
    : { kind: 'unavailable', adapter, command: adapter.command };
}

/** 附加适配器选择输入 */
export interface DapAttachAdapterInput {
  /** 工作目录 */
  cwd: string;
  /** 显式适配器 id */
  adapterId?: string;
  /** 目标端口 */
  port?: number;
  /** 目标主机（缺省 127.0.0.1） */
  host?: string;
  /** 目标进程 id */
  pid?: number;
  /** 适配器配置 */
  configs: Map<string, DapAdapterDefinition>;
  /** 进程可执行名解析器（测试注入） */
  resolveExecutableName?: DapExecutableNameResolver;
  /** V8 inspector 探测器（测试注入） */
  probeV8Inspector?: DapV8InspectorProbe;
}

/**
 * 选择附加适配器：显式 id > pid 运行时推断 > 端口默认值匹配 > V8/debugpy 探测 > 首个可用。
 *
 * @param input 选择输入
 * @returns 选择结论
 */
export async function selectAttachAdapter(
  input: DapAttachAdapterInput,
): Promise<DapLaunchSelection> {
  const all = [...input.configs.values()];
  const explicit = input.adapterId ? input.configs.get(input.adapterId) : undefined;
  if (explicit) {
    return selectionOf(explicit);
  }
  const byName = (name: string): DapAdapterDefinition | undefined =>
    input.configs.get(name);
  // info pid 可执行名直接决定运行时（node → js-debug，python → debugpy 等）
  const runtimeId = runtimeAdapterForPid(
    input.pid,
    input.resolveExecutableName ?? defaultExecutableNameOf,
  );
  const runtimeAdapter = runtimeId ? byName(runtimeId) : undefined;
  if (runtimeAdapter) {
    return selectionOf(runtimeAdapter);
  }
  const portMatches =
    input.port !== undefined
      ? all.filter(
          (adapter) =>
            typeof adapter.attachDefaults?.port === 'number' &&
            adapter.attachDefaults.port === input.port,
        )
      : [];
  if (portMatches.length > 0) {
    for (const adapter of portMatches) {
      const selection = selectionOf(adapter);
      if (selection.kind === 'adapter') {
        return selection;
      }
    }
    return selectionOf(portMatches[0]!);
  }
  if (input.port !== undefined) {
    const host = input.host ?? '127.0.0.1';
    const probe = input.probeV8Inspector ?? defaultProbeV8Inspector;
    const jsDebug = byName('js-debug-adapter');
    let v8 = false;
    if (jsDebug) {
      try {
        v8 = await probe(host, input.port);
      } catch {
        // info 探测失败按非 V8 目标处理，不影响后续 debugpy 回退
      }
    }
    if (jsDebug && v8) {
      return selectionOf(jsDebug);
    }
    const debugpy = byName('debugpy');
    if (debugpy) {
      return selectionOf(debugpy);
    }
  }
  const candidates = all.filter(
    (adapter) =>
      Boolean(adapter.attachDefaults && Object.keys(adapter.attachDefaults).length > 0),
  );
  for (const adapter of candidates) {
    const selection = selectionOf(adapter);
    if (selection.kind === 'adapter') {
      return selection;
    }
  }
  return candidates[0] ? selectionOf(candidates[0]) : { kind: 'none' };
}
