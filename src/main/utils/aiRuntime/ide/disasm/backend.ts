import path from 'node:path';

/** 全部反汇编后端标识 */
export const DISASM_BACKEND_IDS = ['ida', 'ghidra', 'binja'] as const;

/** 反汇编后端标识 */
export type DisasmBackendId = (typeof DISASM_BACKEND_IDS)[number];

/** 后端静态契约，供选择器、存储与 worker 管理共享 */
export interface DisasmBackend {
  /** 后端标识 */
  id: DisasmBackendId;
  /** 展示名 */
  label: string;
  /** 托管数据库子目录 */
  storeDir: string;
  /** 后端数据库扩展名 */
  databaseExt: string;
  /** 计算数据库文件名 */
  databaseName: (stagedName: string) => string;
  /** 判断路径是否为该后端的数据库 */
  isDatabasePath: (filePath: string) => boolean;
  /** worker 脚本文件名 */
  workerFile: string;
  /** 中断方式：进程信号或协议帧 */
  interrupt: 'signal' | 'frame';
  /** Ghidra 拒绝隐藏路径元素，需要用临时目录别名 */
  projectAlias: boolean;
  /** 后端应用打开数据库时会在旁边解包出的扩展名 */
  unpackedExt?: string;
}

/** 三后端静态契约；不依赖任何设置 */
export const DISASM_BACKENDS: Readonly<Record<DisasmBackendId, DisasmBackend>> = {
  ida: {
    id: 'ida',
    label: 'IDA',
    storeDir: 'idbs',
    databaseExt: '.i64',
    databaseName: (name) => `${name}.i64`,
    isDatabasePath: (filePath) => {
      const ext = path.extname(filePath).toLowerCase();
      return ext === '.i64' || ext === '.idb';
    },
    workerFile: 'ida-worker.py',
    interrupt: 'signal',
    projectAlias: false,
    unpackedExt: '.id0',
  },
  ghidra: {
    id: 'ghidra',
    label: 'Ghidra',
    storeDir: 'ghidra-projects',
    databaseExt: '.gpr',
    databaseName: () => 'yuna.gpr',
    isDatabasePath: () => false,
    workerFile: 'ghidra-worker.py',
    interrupt: 'frame',
    projectAlias: true,
  },
  binja: {
    id: 'binja',
    label: 'Binary Ninja',
    storeDir: 'bndbs',
    databaseExt: '.bndb',
    databaseName: (name) => `${name}.bndb`,
    isDatabasePath: (filePath) => path.extname(filePath).toLowerCase() === '.bndb',
    workerFile: 'binja-worker.py',
    interrupt: 'signal',
    projectAlias: false,
  },
};

/** 判断值是否为合法后端标识 */
export function isDisasmBackendId(value: unknown): value is DisasmBackendId {
  return typeof value === 'string' && (DISASM_BACKEND_IDS as readonly string[]).includes(value);
}

/** 返回路径对应的数据库后端；非数据库返回 undefined */
export function databaseOwner(filePath: string): DisasmBackend | undefined {
  return DISASM_BACKEND_IDS.map((id) => DISASM_BACKENDS[id]).find((backend) =>
    backend.isDatabasePath(filePath),
  );
}
