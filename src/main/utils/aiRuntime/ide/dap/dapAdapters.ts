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
  /** 适用语言（配置展示用） */
  languages?: readonly string[];
  /** 启动默认参数 */
  launchDefaults?: Record<string, unknown>;
  /** 附加默认参数 */
  attachDefaults?: Record<string, unknown>;
  /** 是否接受目录作为启动目标 */
  acceptsDirectoryProgram?: boolean;
  /** 连接模式（socket=适配器监听宿主连接；reverse=宿主监听适配器回连） */
  transport?: 'stdio' | 'socket' | 'reverse';
  /** socket 模式监听参数（缺省 --listen host:port） */
  socketArgs?: (port: number) => string[];
  /** 是否支持同一连接多轮 launch（缺省按未知处理） */
  supportsConnectionReuse?: boolean;
}

/** 内置适配器 */
export const DAP_ADAPTERS: readonly DapAdapterDefinition[] = [
  {
    id: 'debugpy',
    command: 'python',
    args: ['-m', 'debugpy.adapter'],
    fileTypes: ['.py'], languages: ['python'],
    rootMarkers: ['pyproject.toml', 'requirements.txt', 'setup.py'],
    launchDefaults: { request: 'launch', justMyCode: false, stopOnEntry: true },
    attachDefaults: { request: 'attach', justMyCode: false },
  },
  {
    id: 'dlv',
    command: 'dlv',
    args: ['dap'],
    fileTypes: ['.go'], languages: ['go'],
    rootMarkers: ['go.mod', 'go.work'],
    launchDefaults: { request: 'launch', mode: 'debug', stopOnEntry: true },
    attachDefaults: { request: 'attach', mode: 'local' },
    acceptsDirectoryProgram: true,
    transport: 'reverse',
  },
  {
    id: 'lldb-dap',
    command: 'lldb-dap',
    args: [],
    fileTypes: ['.c', '.cc', '.cpp', '.m', '.mm', '.rs', '.swift', '.zig'], languages: ['c', 'cpp', 'rust', 'swift', 'zig'],
    rootMarkers: ['Cargo.toml', 'CMakeLists.txt', 'Makefile', 'Package.swift'],
    launchDefaults: { request: 'launch', stopOnEntry: true },
    attachDefaults: { request: 'attach' },
  },
  {
    id: 'gdb',
    command: 'gdb',
    args: ['-i', 'dap'],
    fileTypes: ['.c', '.cc', '.cpp', '.h', '.hpp', '.rs'], languages: ['c', 'cpp', 'rust'],
    rootMarkers: ['Makefile', 'CMakeLists.txt', 'Cargo.toml', 'compile_commands.json'],
    launchDefaults: {
      request: 'launch',
      stopOnEntry: true,
      stopAtBeginningOfMainSubprogram: true,
    },
    attachDefaults: { request: 'attach' },
  },
  {
    id: 'codelldb',
    command: 'codelldb',
    args: ['--port', '${port}'],
    fileTypes: ['.c', '.cc', '.cpp', '.rs', '.zig'], languages: ['c', 'cpp', 'rust'],
    rootMarkers: ['Cargo.toml', 'CMakeLists.txt', 'Makefile', 'build.zig'],
    launchDefaults: { request: 'launch', stopOnEntry: true },
    attachDefaults: { request: 'attach' },
    transport: 'socket',
  },
  {
    id: 'rdbg',
    command: 'rdbg',
    args: ['--open', '--command', '--'],
    fileTypes: ['.rb', '.rake', '.gemspec'], languages: ['ruby'],
    rootMarkers: ['Gemfile', 'Rakefile', '.ruby-version'],
    launchDefaults: { request: 'launch', type: 'rdbg' },
  },
  {
    id: 'js-debug-adapter',
    command: 'js-debug-adapter',
    args: [],
    fileTypes: ['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts'], languages: ['javascript', 'typescript'],
    rootMarkers: ['package.json', 'tsconfig.json', 'jsconfig.json'],
    launchDefaults: { request: 'launch', type: 'pwa-node', stopOnEntry: true },
  },
  {
    id: 'netcoredbg',
    command: 'netcoredbg',
    args: ['--interpreter=vscode'],
    fileTypes: ['.cs', '.csx', '.fs', '.fsx'], languages: ['csharp', 'fsharp'],
    rootMarkers: ['*.sln', '*.csproj', '*.fsproj', 'global.json'],
    launchDefaults: { request: 'launch', stopAtEntry: true },
  },
  {
    id: 'kotlin-debug-adapter',
    command: 'kotlin-debug-adapter',
    args: [],
    fileTypes: ['.kt', '.kts'], languages: ['kotlin'],
    rootMarkers: ['build.gradle', 'build.gradle.kts', 'pom.xml', 'settings.gradle'],
    launchDefaults: { request: 'launch', mainClass: '', projectRoot: '' },
  },
  {
    id: 'php-debug-adapter',
    command: 'php-debug-adapter',
    args: [],
    fileTypes: ['.php', '.phtml'], languages: ['php'],
    rootMarkers: ['composer.json', 'composer.lock'],
    launchDefaults: { request: 'launch', stopOnEntry: true },
  },
  {
    id: 'bash-debug-adapter',
    command: 'bash-debug-adapter',
    args: [],
    fileTypes: ['.sh', '.bash'], languages: ['shell'],
    rootMarkers: ['.git'],
    launchDefaults: {
      request: 'launch',
      type: 'bashdb',
      pathBashdb: 'bashdb',
      pathBash: 'bash',
    },
  },
  {
    id: 'dart-debug-adapter',
    command: 'dart',
    args: ['debug_adapter'],
    fileTypes: ['.dart'], languages: ['dart'],
    rootMarkers: ['pubspec.yaml', 'pubspec.lock'],
    launchDefaults: { request: 'launch', stopOnEntry: true },
  },
  {
    id: 'flutter-debug-adapter',
    command: 'dart',
    args: ['debug_adapter', '--flutter-sdk-path', ''],
    fileTypes: ['.dart'], languages: ['dart', 'flutter'],
    rootMarkers: ['pubspec.yaml', 'android', 'ios', 'lib/main.dart'],
    launchDefaults: { request: 'launch' },
  },
  {
    id: 'elixir-ls-debugger',
    command: 'elixir-ls-debugger',
    args: [],
    fileTypes: ['.ex', '.exs', '.heex', '.eex'], languages: ['elixir'],
    rootMarkers: ['mix.exs', 'mix.lock'],
    launchDefaults: { request: 'launch', type: 'mix_task', task: 'run', stopOnEntry: true },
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
