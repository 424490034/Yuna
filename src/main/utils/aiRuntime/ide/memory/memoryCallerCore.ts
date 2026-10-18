// info 记忆调用者三态绑定（P3.3）：已绑定 / 陈旧具名（绝不回退）/ legacy
// info 具名但已消失的调用者绝不回退 legacy，避免记忆归属静默错挂到共享 legacy 空间

// info 调用者上下文（会话透传的绑定信息）
export interface MemoryCallerContext {
  // info 显式绑定的 agent id
  agentId?: string;
  // info 别名字符串（子代理别名解引用到真实 id）
  aliasOf?: string;
}

// info 调用者注册表读取缝（AgentRegistryCore 适配）
export interface MemoryCallerRegistry {
  // info 按 id 取登记项（不存在 undefined）
  get(id: string): { id: string } | undefined;
}

// info 调用者解析三态
export type MemoryCallerKind = 'bound' | 'stale-named' | 'legacy';

// info 调用者解析结果
export interface MemoryCallerResolution {
  // info 三态
  kind: MemoryCallerKind;
  // info 解析出的 agent id（legacy 无 id）
  agentId?: string;
}

// info 解析记忆调用者绑定（aliasOf 优先解引用；具名消失返回 stale-named，绝不回退）
export function resolveMemoryCaller(
  context: MemoryCallerContext | undefined,
  registry: MemoryCallerRegistry,
): MemoryCallerResolution {
  const named = context?.agentId;
  if (!named) {
    return { kind: 'legacy' };
  }
  // info 别名解引用：子代理别名指向真实 id
  const target = context?.aliasOf ?? named;
  const ref = registry.get(target);
  if (ref) {
    return { kind: 'bound', agentId: ref.id };
  }
  // info 具名但已消失：绝不回退 legacy
  return { kind: 'stale-named', agentId: target };
}
