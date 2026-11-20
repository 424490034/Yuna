// info 能力方法链参数归一：xd:// 设备写不经过主进程 zod 默认值，缺失 args 时在此补空数组
// info 上游 call 链要求每一步都带 args（零参数方法传 []），否则以 invalid arguments 拒绝

/** 判断是否为普通对象（排除 null 与数组） */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 归一能力入参里的方法链：每步缺失 args 时补空数组；无链或链结构非法时原样返回 */
export function normalizeCapabilityChainArgs(params: unknown): unknown {
  if (!isRecord(params)) {
    return params;
  }
  const chain = params.chain;
  if (!Array.isArray(chain)) {
    return params;
  }
  let changed = false;
  const normalized = chain.map((step) => {
    if (!isRecord(step) || step.args !== undefined) {
      return step;
    }
    changed = true;
    return { ...step, args: [] };
  });
  return changed ? { ...params, chain: normalized } : params;
}
