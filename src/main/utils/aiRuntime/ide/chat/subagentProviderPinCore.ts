/**
 * subagentProviderPinCore — 子代理 provider 钉住纯核心（洋葱圈 Core 层）
 *
 * 口径：
 * - 子代理继承上游会话实际使用的 provider 路由，钉住键为 providerKey；
 * - 同厂商内账户池轮换允许，跨 provider / 跨条目静默切换禁止；
 * - 钉住不可用时由调用方显式告警回退上游模型或显式失败；
 * - 上游无模型解析结果时不钉住，保持既有路由语义。
 */

/** 子代理 provider 钉住记录 */
export interface SubagentProviderPin {
  /** 钉住的 provider 运行时键（运行时配置 providerKey） */
  providerKey: string;
  /** 钉住时的厂商标识（同厂商账户池轮换的放行依据） */
  vendorId?: string;
  /** 钉住来源模型条目 id（钉住不可用时回退解析入口） */
  modelId?: string;
}

/** 钉住字段宿主（任务条目与持久化记录的最小结构） */
export interface SubagentProviderPinHolder {
  /** 钉住记录（缺省表示未钉住） */
  providerPin?: SubagentProviderPin;
}

/**
 * 归一原始钉住值。
 *
 * 非对象、空 providerKey 均视为未钉住；字符串字段去首尾空白，空值不落键。
 *
 * @param raw 持久化或内部传入的原始值
 * @returns 归一后的钉住记录
 */
export function normalizeSubagentProviderPin(raw: unknown): SubagentProviderPin | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  const providerKey = typeof record.providerKey === 'string' ? record.providerKey.trim() : '';
  if (!providerKey) {
    return undefined;
  }
  const vendorId = typeof record.vendorId === 'string' ? record.vendorId.trim() : '';
  const modelId = typeof record.modelId === 'string' ? record.modelId.trim() : '';
  return {
    providerKey,
    ...(vendorId ? { vendorId } : {}),
    ...(modelId ? { modelId } : {}),
  };
}

/**
 * 写入钉住记录（undefined 等价解钉）。
 *
 * @param holder 任务条目或持久化记录
 * @param pin 钉住记录
 */
export function applySubagentProviderPin(
  holder: SubagentProviderPinHolder,
  pin: SubagentProviderPin | undefined,
): void {
  const normalized = normalizeSubagentProviderPin(pin);
  if (!normalized) {
    delete holder.providerPin;
    return;
  }
  holder.providerPin = normalized;
}

/**
 * 读取钉住记录（未钉住或记录损坏返回 undefined）。
 *
 * @param holder 任务条目或持久化记录
 * @returns 归一后的钉住记录
 */
export function readSubagentProviderPin(
  holder: SubagentProviderPinHolder,
): SubagentProviderPin | undefined {
  return normalizeSubagentProviderPin(holder.providerPin);
}

/** 钉住兼容判定输入 */
export interface SubagentProviderPinCheckParams {
  /** 钉住记录（缺省表示未钉住） */
  pin?: SubagentProviderPin;
  /** 实际解析到的 provider 运行时键 */
  resolvedProviderKey?: string;
  /** 实际解析到的厂商标识 */
  resolvedVendorId?: string;
  /** 是否处于账户池轮换上下文（同厂商放行） */
  accountPoolRotation?: boolean;
}

/** 钉住兼容判定结论 */
export type SubagentProviderPinVerdict =
  | { compatible: true; reason: 'unpinned' | 'matched' | 'same-vendor-rotation' }
  | { compatible: false; reason: string };

/**
 * 判定实际解析路由是否满足 provider 钉住。
 *
 * @param params 钉住记录与实际解析结果
 * @returns 兼容结论（不兼容时携带可读原因）
 */
export function judgeSubagentProviderPin(
  params: SubagentProviderPinCheckParams,
): SubagentProviderPinVerdict {
  const pin = params.pin;
  if (!pin) {
    return { compatible: true, reason: 'unpinned' };
  }
  const resolvedProviderKey = params.resolvedProviderKey?.trim() ?? '';
  if (!resolvedProviderKey) {
    return {
      compatible: false,
      reason: `provider 钉住「${pin.providerKey}」缺少实际解析结果`,
    };
  }
  if (resolvedProviderKey === pin.providerKey) {
    return { compatible: true, reason: 'matched' };
  }
  // info 同厂商账户池轮换：仅账户切换放宽，仍由调用方保留轮换语义
  const sameVendorRotation = Boolean(
    params.accountPoolRotation &&
      pin.vendorId &&
      params.resolvedVendorId &&
      pin.vendorId === params.resolvedVendorId,
  );
  if (sameVendorRotation) {
    return { compatible: true, reason: 'same-vendor-rotation' };
  }
  return {
    compatible: false,
    reason:
      `解析到 provider「${resolvedProviderKey}」，与上游 provider 钉住「${pin.providerKey}」不一致` +
      (params.accountPoolRotation
        ? '（跨厂商账户池轮换已拒绝）'
        : '（跨 provider 静默切换已禁止）'),
  };
}

/** 钉住回退决策输入 */
export interface SubagentProviderPinRecoveryParams extends SubagentProviderPinCheckParams {
  /** 钉住模型是否可重新解析到同一 provider */
  pinnedModelAvailable: boolean;
}

/** 钉住回退决策 */
export type SubagentProviderPinRecovery =
  | { action: 'accept'; reason: 'unpinned' | 'matched' | 'same-vendor-rotation' }
  | { action: 'fallback'; reason: string }
  | { action: 'fail'; reason: string };

/**
 * 规划钉住不可用时的处理：优先显式告警回退钉住模型，否则显式失败。
 *
 * @param params 钉住记录、实际解析结果与钉住模型可用性
 * @returns 处理决策
 */
export function planSubagentProviderPinRecovery(
  params: SubagentProviderPinRecoveryParams,
): SubagentProviderPinRecovery {
  const verdict = judgeSubagentProviderPin(params);
  if (verdict.compatible) {
    return { action: 'accept', reason: verdict.reason };
  }
  if (params.pinnedModelAvailable) {
    return { action: 'fallback', reason: verdict.reason };
  }
  return { action: 'fail', reason: verdict.reason };
}

/**
 * worker 侧钉住断言：路由不满足钉住时显式抛错，禁止静默换 provider。
 *
 * @param params 钉住记录与实际运行时配置
 */
export function assertSubagentProviderPin(params: SubagentProviderPinCheckParams): void {
  const verdict = judgeSubagentProviderPin(params);
  if (!verdict.compatible) {
    throw new Error(`子代理 provider 钉住校验失败：${verdict.reason}`);
  }
}
