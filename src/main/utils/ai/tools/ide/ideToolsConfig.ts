// info AI 文件工具固定使用 IDE 原生代理实现，不再提供 legacy 模式
// info 配置文件仅保留推测执行设置（userData/ai-tools-config.json）

import Store from 'electron-store';

/** electron-store 实例 schema */
interface AiToolsConfigSchema {
  /** 推测执行开关（默认开；env YUAN_SPECULATIVE_READ 可覆盖） */
  speculativeExecutionEnabled: boolean;
  /** 推测执行并发上限（1-4，默认 2） */
  speculativeExecutionMaxInFlight: number;
}

/** 独立配置文件（userData/ai-tools-config.json） */
const store = new Store<AiToolsConfigSchema>({
  name: 'ai-tools-config',
  defaults: {
    // info 默认开启推测读：流式参数稳定后提前执行 read，掩盖工具往返延迟
    speculativeExecutionEnabled: true,
    speculativeExecutionMaxInFlight: 2,
  },
});

/** 推测执行设置（本地读预判；默认开、并发 2） */
export interface SpeculativeExecutionSettings {
  enabled: boolean;
  maxInFlight: number;
}

/** 推测执行设置补丁（仅显式字段生效） */
export interface SpeculativeExecutionSettingsPatch {
  enabled?: boolean;
  maxInFlight?: number;
}

/** 从 env 解析推测执行开关覆盖（YUAN_SPECULATIVE_READ=1/0/true/false；非法值忽略） */
function resolveSpeculativeEnabledFromEnv(): boolean | undefined {
  const raw = process.env.YUAN_SPECULATIVE_READ;
  if (raw === '1' || raw === 'true') {
    return true;
  }
  if (raw === '0' || raw === 'false') {
    return false;
  }
  return undefined;
}

/** 并发上限归一（1-4 整数；非法值回落默认 2） */
function normalizeSpeculativeMaxInFlight(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.min(4, Math.max(1, Math.floor(raw)));
  }
  return 2;
}

/** 读取推测执行设置（env 开关覆盖优先；store 未写入时用默认值） */
export function getSpeculativeExecutionSettings(): SpeculativeExecutionSettings {
  return {
    enabled:
      resolveSpeculativeEnabledFromEnv() ?? store.get('speculativeExecutionEnabled') ?? true,
    maxInFlight: normalizeSpeculativeMaxInFlight(
      store.get('speculativeExecutionMaxInFlight'),
    ),
  };
}

/** 写入推测执行设置（仅显式字段生效；解释为下一次流式轮次生效） */
export function setSpeculativeExecutionSettings(
  patch: SpeculativeExecutionSettingsPatch,
): void {
  if (patch.enabled !== undefined) {
    store.set('speculativeExecutionEnabled', patch.enabled);
  }
  if (patch.maxInFlight !== undefined) {
    store.set('speculativeExecutionMaxInFlight', normalizeSpeculativeMaxInFlight(patch.maxInFlight));
  }
}
