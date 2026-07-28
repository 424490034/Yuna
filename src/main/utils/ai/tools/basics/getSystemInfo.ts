import * as z from 'zod';
import * as si from 'systeminformation';
// info 获取宿主机器的全面系统信息工具
// info D5: 添加 outputSchema + toModelOutput，裁剪敏感字段（MAC/序列号）
// info 注：系统信息结构复杂且无成功/失败二态，outputSchema 用宽松描述，strict 不启用
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';

/** 系统信息查询类型 */
type SystemInfoType =
  | 'all'
  | 'cpu'
  | 'mem'
  | 'diskLayout'
  | 'osInfo'
  | 'networkInterfaces'
  | 'battery'
  | 'graphics';

/** getSystemInfo 工具参数类型 */
type GetSystemInfoParams = {
  /** 要查询的系统信息类型 */
  type?: SystemInfoType;
};

/** 工具参数定义 */
const parameters = z.object({
  type: z
    .enum([
      'all',
      'cpu',
      'mem',
      'diskLayout',
      'osInfo',
      'networkInterfaces',
      'battery',
      'graphics',
    ])
    .describe(
      '要查询的系统信息类型。可选值包括："cpu"、"mem"、"diskLayout"、"osInfo"、"networkInterfaces"、"battery"、"graphics"或 "all"。默认为 "all"。',
    )
    .optional(),
});

// info D5: 系统信息输出 Schema — 宽松描述顶层结构
// info 各字段 optional（按 queryType 动态返回），值用 unknown（systeminformation 返回值结构复杂且嵌套深）
const systemInfoOutputSchema = z
  .object({
    cpu: z.unknown().optional().describe('CPU 信息'),
    mem: z.unknown().optional().describe('内存信息'),
    diskLayout: z.unknown().optional().describe('磁盘布局'),
    osInfo: z.unknown().optional().describe('操作系统信息'),
    networkInterfaces: z.unknown().optional().describe('网络接口'),
    battery: z.unknown().optional().describe('电池信息'),
    graphics: z.unknown().optional().describe('显卡信息'),
  })
  .describe('系统信息对象（按 queryType 动态返回字段）');

// info D5: 系统信息输出类型
export type SystemInfoOutput = z.infer<typeof systemInfoOutputSchema>;

// info D5: 脱敏 MAC 地址 — 保留格式但替换为 X，避免泄漏真实 MAC
function redactMac(mac: string): string {
  if (!mac || mac === '-') return mac;
  return mac.replace(/[0-9A-Fa-f]{2}/g, 'XX');
}

// info D5: 递归遍历对象，脱敏敏感字段（mac / serialNum / serial）
// info 避免把硬件序列号、MAC 地址等隐私信息发给模型
function redactSensitiveFields(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSensitiveFields);
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(obj)) {
      if (key === 'mac' && typeof val === 'string') {
        result[key] = redactMac(val);
      } else if (
        (key === 'serialNum' || key === 'serial') &&
        typeof val === 'string'
      ) {
        result[key] = '[REDACTED]';
      } else {
        result[key] = redactSensitiveFields(val);
      }
    }
    return result;
  }
  return value;
}

// info D5: 把 execute 返回值转为模型可见内容
// info 脱敏敏感字段后透传 json，让模型看到结构化系统信息但不含隐私数据
function systemInfoModelOutput(output: unknown): ToolModelOutput {
  const redacted = redactSensitiveFields(output);
  return { type: 'json', value: redacted };
}

/**
 * 获取宿主机器的全面系统信息工具
 * 支持按需查询或一次性获取所有信息
 */
export const getSystemInfo: AnyAgentTool<GetSystemInfoParams> = {
  name: 'getSystemInfo',
  description:
    '获取宿主机器的全面系统信息，支持按需查询或一次性获取所有信息。详细功能包括：1. **CPU信息**：核心数、型号、速度，用于评估计算能力；2. **内存信息**：总内存、空闲内存，用于检查资源是否充足；3. **磁盘布局**：分区大小、类型，用于检查存储空间；4. **操作系统**：版本、平台，用于兼容性检查；5. **网络接口**：IP地址、MAC地址，用于网络诊断；6. **电池/显卡**：硬件状态。此工具对于环境诊断、性能分析以及在执行资源密集型任务前的环境检查（如磁盘空间检查）至关重要。',
  parameters,
  // info D5: 输出 schema — 宽松描述顶层结构，给 provider 提供结构提示
  outputSchema: systemInfoOutputSchema,
  // info D5: 不启用 strict — 系统信息字段按 queryType 动态返回，强约束会导致 provider 困惑
  // strict: false,  （默认即 false，省略）
  // info D5: 模型可见内容转换 — 脱敏敏感字段后透传 json
  toModelOutput: ({ output }) => systemInfoModelOutput(output),
  execute: async (params) => {
    const { type } = params;

    // info D5: 失败时抛异常（不再返回字符串），让 AI SDK 错误处理机制接管
    const result: Record<string, unknown> = {};
    const queryType = type ?? 'all';

    if (queryType === 'all' || queryType === 'cpu') {
      result.cpu = await si.cpu();
    }
    if (queryType === 'all' || queryType === 'mem') {
      result.mem = await si.mem();
    }
    if (queryType === 'all' || queryType === 'diskLayout') {
      result.diskLayout = await si.diskLayout();
    }
    if (queryType === 'all' || queryType === 'osInfo') {
      result.osInfo = await si.osInfo();
    }
    if (queryType === 'all' || queryType === 'networkInterfaces') {
      result.networkInterfaces = await si.networkInterfaces();
    }
    if (queryType === 'all' || queryType === 'battery') {
      result.battery = await si.battery();
    }
    if (queryType === 'all' || queryType === 'graphics') {
      result.graphics = await si.graphics();
    }

    return result;
  },
};
