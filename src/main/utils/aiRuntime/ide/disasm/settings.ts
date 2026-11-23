/** 反汇编后端选择：auto 按 IDA → Ghidra，binja 仅显式 */
export type DisassemblerBackendChoice = 'auto' | 'ida' | 'ghidra' | 'binja' | 'none';

/** 反汇编设置 */
export interface DisassemblerSettings {
  /** 后端选择 */
  backend: DisassemblerBackendChoice;
  /** 同时打开的数据库上限 */
  maxOpen: number;
  /** 无引用数据库空闲关闭秒数，0 表示不自动关闭 */
  idleCloseSec: number;
  /** IDA 安装目录覆盖 */
  idaInstallDir: string;
  /** Ghidra 安装目录覆盖 */
  ghidraInstallDir: string;
  /** Binary Ninja 安装目录覆盖 */
  binjaInstallDir: string;
  /** Python 解释器覆盖 */
  pythonPath: string;
}

/** 默认设置，与后端选择语义保持一致 */
export const DEFAULT_DISASSEMBLER_SETTINGS: DisassemblerSettings = {
  backend: 'auto',
  maxOpen: 4,
  idleCloseSec: 900,
  idaInstallDir: '',
  ghidraInstallDir: '',
  binjaInstallDir: '',
  pythonPath: '',
};

/** 后端选择合法值 */
export const DISASSEMBLER_BACKEND_CHOICES: readonly DisassemblerBackendChoice[] = [
  'auto',
  'ida',
  'ghidra',
  'binja',
  'none',
];

/** 判断普通对象 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取字符串，非字符串返回空串 */
function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 读取枚举后端，非法值回落 auto */
function readBackend(value: unknown): DisassemblerBackendChoice {
  if (typeof value !== 'string') {
    return DEFAULT_DISASSEMBLER_SETTINGS.backend;
  }
  const normalized = value.trim().toLowerCase();
  return (DISASSEMBLER_BACKEND_CHOICES as readonly string[]).includes(normalized)
    ? (normalized as DisassemblerBackendChoice)
    : DEFAULT_DISASSEMBLER_SETTINGS.backend;
}

/** 读取整数并钳制范围 */
function readInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/** 从扁平键或嵌套 disassembler 对象读取原始值 */
function readRaw(
  source: Record<string, unknown>,
  key: keyof DisassemblerSettings,
): unknown {
  if (key === 'pythonPath') {
    if (Object.prototype.hasOwnProperty.call(source, 'disassembler.python')) {
      return source['disassembler.python'];
    }
    if (Object.prototype.hasOwnProperty.call(source, 'python')) {
      return source.python;
    }
  }
  if (Object.prototype.hasOwnProperty.call(source, `disassembler.${key}`)) {
    return source[`disassembler.${key}`];
  }
  return source[key];
}

/** 归一化反汇编设置；非法值回落安全默认 */
export function normalizeDisassemblerSettings(raw?: unknown): DisassemblerSettings {
  const source = isPlainRecord(raw) ? raw : {};
  const nested = isPlainRecord(source.disassembler) ? source.disassembler : {};
  const look = (key: keyof DisassemblerSettings): unknown => {
    if (key === 'pythonPath' && Object.prototype.hasOwnProperty.call(nested, 'python')) {
      return nested.python;
    }
    return Object.prototype.hasOwnProperty.call(nested, key) ? nested[key] : readRaw(source, key);
  };
  return {
    backend: readBackend(look('backend')),
    maxOpen: readInt(look('maxOpen'), DEFAULT_DISASSEMBLER_SETTINGS.maxOpen, 1, 64),
    idleCloseSec: readInt(
      look('idleCloseSec'),
      DEFAULT_DISASSEMBLER_SETTINGS.idleCloseSec,
      0,
      86_400,
    ),
    idaInstallDir: readString(look('idaInstallDir')),
    ghidraInstallDir: readString(look('ghidraInstallDir')),
    binjaInstallDir: readString(look('binjaInstallDir')),
    pythonPath: readString(look('pythonPath')),
  };
}
