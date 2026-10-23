/**
 * 调试适配器登记与命令解析
 *
 * 口径：
 * - 只登记命令与启动默认值，不内置任何适配器实现；
 * - 按程序扩展名推断首选适配器；找不到时报错并提示显式指定；
 * - 命令解析按 PATH 查找，Windows 兼容 .exe/.cmd/.bat。
 */

import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';

/** 适配器定义 */
export interface DapAdapterDefinition {
  /** 适配器标识 */
  id: string;
  /** 可执行命令 */
  command: string;
  /** 固定参数 */
  args: readonly string[];
  /** 适用扩展名 */
  fileTypes: readonly string[];
  /** 项目根标记文件 */
  rootMarkers: readonly string[];
  /** 启动默认参数 */
  launchDefaults?: Record<string, unknown>;
  /** 是否接受目录作为启动目标 */
  acceptsDirectoryProgram?: boolean;
  /** 连接模式（socket 模式由适配器监听端口） */
  transport?: 'stdio' | 'socket';
}

/** 内置适配器 */
export const DAP_ADAPTERS: readonly DapAdapterDefinition[] = [
  {
    id: 'debugpy',
    command: 'python',
    args: ['-m', 'debugpy.adapter'],
    fileTypes: ['.py'],
    rootMarkers: ['pyproject.toml', 'requirements.txt', 'setup.py'],
    launchDefaults: { request: 'launch', justMyCode: false, stopOnEntry: true },
  },
  {
    id: 'dlv',
    command: 'dlv',
    args: ['dap'],
    fileTypes: ['.go'],
    rootMarkers: ['go.mod', 'go.work'],
    launchDefaults: { request: 'launch', mode: 'debug', stopOnEntry: true },
    acceptsDirectoryProgram: true,
    transport: 'socket',
  },
  {
    id: 'lldb-dap',
    command: 'lldb-dap',
    args: [],
    fileTypes: ['.c', '.cc', '.cpp', '.m', '.mm', '.rs', '.swift', '.zig'],
    rootMarkers: ['Cargo.toml', 'CMakeLists.txt', 'Makefile', 'Package.swift'],
    launchDefaults: { request: 'launch', stopOnEntry: true },
  },
  {
    id: 'gdb',
    command: 'gdb',
    args: ['-i', 'dap'],
    fileTypes: ['.c', '.cc', '.cpp', '.h', '.hpp', '.rs'],
    rootMarkers: ['Makefile', 'CMakeLists.txt', 'Cargo.toml', 'compile_commands.json'],
    launchDefaults: {
      request: 'launch',
      stopOnEntry: true,
      stopAtBeginningOfMainSubprogram: true,
    },
  },
  {
    id: 'codelldb',
    command: 'codelldb',
    args: [],
    fileTypes: ['.c', '.cc', '.cpp', '.rs', '.zig'],
    rootMarkers: ['Cargo.toml', 'CMakeLists.txt', 'Makefile', 'build.zig'],
    launchDefaults: { request: 'launch', stopOnEntry: true },
  },
  {
    id: 'rdbg',
    command: 'rdbg',
    args: ['--open', '--sock-path', '-', '--command'],
    fileTypes: ['.rb'],
    rootMarkers: ['Gemfile', 'Rakefile'],
    launchDefaults: { request: 'launch', stopOnEntry: true },
  },
  {
    id: 'js-debug-adapter',
    command: 'js-debug-adapter',
    args: [],
    fileTypes: ['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts'],
    rootMarkers: ['package.json', 'tsconfig.json'],
    launchDefaults: { request: 'launch', stopOnEntry: true },
  },
];

/** 列出内置适配器 */
export function listDapAdapters(): DapAdapterDefinition[] {
  return [...DAP_ADAPTERS];
}

/** 按标识查找适配器（大小写无关） */
export function findDapAdapter(id: string): DapAdapterDefinition | undefined {
  const normalized = id.trim().toLowerCase();
  return DAP_ADAPTERS.find((adapter) => adapter.id.toLowerCase() === normalized);
}

/**
 * 按程序路径推断适配器
 *
 * @param programPath 程序路径
 * @returns 适配器；无法推断时 undefined
 */
export function inferDapAdapter(programPath: string): DapAdapterDefinition | undefined {
  const lowered = programPath.trim().toLowerCase();
  const extension = lowered.slice(lowered.lastIndexOf('.'));
  return DAP_ADAPTERS.find((adapter) => adapter.fileTypes.includes(extension));
}

/** Windows 可执行扩展名 */
const WINDOWS_EXTENSIONS = ['.exe', '.cmd', '.bat', ''];

/**
 * 在 PATH 中解析可执行文件
 *
 * @param command 命令或绝对路径
 * @returns 绝对路径；未找到返回 null
 */
export function resolveExecutable(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed) {
    return null;
  }
  const hasSeparator = trimmed.includes('/') || trimmed.includes('\\');
  const candidates: string[] = [];
  if (path.isAbsolute(trimmed) || hasSeparator) {
    candidates.push(path.resolve(trimmed));
  } else {
    const pathValue = process.env.PATH ?? '';
    for (const dir of pathValue.split(path.delimiter)) {
      if (!dir) {
        continue;
      }
      if (process.platform === 'win32') {
        for (const extension of WINDOWS_EXTENSIONS) {
          candidates.push(path.join(dir, `${trimmed}${extension}`));
        }
      } else {
        candidates.push(path.join(dir, trimmed));
      }
    }
  }
  for (const candidate of candidates) {
    try {
      const stat = statSync(candidate);
      if (!stat.isFile()) {
        continue;
      }
      if (process.platform !== 'win32') {
        accessSync(candidate, constants.X_OK);
      }
      return candidate;
    } catch {
      // info 继续尝试下一个候选
    }
  }
  return null;
}

/** 适配器可用性 */
export interface DapAdapterAvailability {
  /** 适配器 */
  adapter: DapAdapterDefinition;
  /** 解析到的命令路径 */
  commandPath: string | null;
}

/**
 * 列出本机可用适配器
 *
 * @returns 适配器与命令路径
 */
export function listAvailableDapAdapters(): DapAdapterAvailability[] {
  return DAP_ADAPTERS.map((adapter) => ({
    adapter,
    commandPath: resolveExecutable(adapter.command),
  }));
}
