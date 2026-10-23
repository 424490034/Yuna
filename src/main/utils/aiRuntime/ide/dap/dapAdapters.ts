/**
 * 调试适配器登记表
 *
 * 口径：
 * - 只登记命令与启动默认值，不内置任何适配器实现；
 * - 按程序扩展名推断首选适配器；找不到时报错并提示显式指定。
 */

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
