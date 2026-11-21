import type { SettingDefinition } from './settingsRegistryCore';

/** 后端可选值，顺序与设置面板一致 */
const BACKEND_VALUES = ['auto', 'ghidra', 'ida', 'binja', 'none'] as const;

/** 钳制整数范围 */
function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/** 反汇编设置叶子项；后端选择与数据库生命周期集中在此 */
export function disassemblerSettingDefinitions(): readonly SettingDefinition[] {
  return [
    {
      id: 'disassembler.backend',
      type: 'enum',
      default: 'auto',
      enumValues: BACKEND_VALUES,
      description: '二进制分析后端：auto 优先 IDA 再 Ghidra，Binary Ninja 仅显式选择',
    },
    {
      id: 'disassembler.maxOpen',
      type: 'number',
      default: 4,
      description: '同时打开的反汇编数据库上限',
      normalize: (value) => clampInt(value, 4, 1, 64),
    },
    {
      id: 'disassembler.idleCloseSec',
      type: 'number',
      default: 900,
      description: '无引用数据库空闲关闭秒数（0 表示不自动关闭）',
      normalize: (value) => clampInt(value, 900, 0, 86_400),
    },
    {
      id: 'disassembler.idaInstallDir',
      type: 'string',
      default: '',
      description: 'IDA 安装目录（含 idalib）；留空自动探测',
    },
    {
      id: 'disassembler.ghidraInstallDir',
      type: 'string',
      default: '',
      description: 'Ghidra 安装目录；留空自动探测',
    },
    {
      id: 'disassembler.binjaInstallDir',
      type: 'string',
      default: '',
      description: 'Binary Ninja 安装目录（含核心库）；留空自动探测',
    },
    {
      id: 'disassembler.python',
      type: 'string',
      default: '',
      description: '反汇编 worker 使用的 Python 解释器；留空自动探测',
    },
  ];
}
