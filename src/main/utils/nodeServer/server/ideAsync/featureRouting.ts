import {
  parseFeatureEnvelope,
  type FeatureContext,
  type FeatureEnvelope,
  type FeatureEnvelopeResult,
  type FeatureType,
} from './featureEnvelope';

/** 轮次特性输入（chatRpc 透传给 ide 轮次上下文的类型化载体） */
export interface FeatureTurnInput {
  /** 特性类型（缺省 app） */
  featureType: FeatureType;
  /** 特性上下文（仅白名单字段） */
  featureContext?: FeatureContext;
}

/** 终端快照注入上限（防超长快照挤占轮次上下文） */
const TERMINAL_SNAPSHOT_INJECT_LIMIT = 4_000;

/** 判断值是否为普通对象（与信封解析同口径，拒绝数组与类实例） */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** 判断对象是否携带非 undefined 的自有键（与信封解析的缺省裁决一致） */
function hasProvidedKey(target: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key) && target[key] !== undefined;
}

/**
 * 从聊天载荷提取特性信封
 * 仅取 featureType / featureContext 两键，其它载荷键不参与白名单校验；
 * 缺省 featureType 回落 app，非法输入返回错误码（不抛异常）。
 * @param payload chat:send 等载荷（未知形状）
 */
export function extractFeatureTurnInput(payload: unknown): FeatureEnvelopeResult {
  try {
    if (!isPlainRecord(payload)) {
      return { ok: false, error: 'invalid_context' };
    }

    /** 是否携带显式特性类型 */
    const hasFeatureType = hasProvidedKey(payload, 'featureType');
    /** 是否携带显式特性上下文 */
    const hasFeatureContext = hasProvidedKey(payload, 'featureContext');

    return parseFeatureEnvelope({
      ...(hasFeatureType ? { featureType: payload.featureType } : {}),
      ...(hasFeatureContext ? { featureContext: payload.featureContext } : {}),
    });
  } catch {
    return { ok: false, error: 'invalid_context' };
  }
}

/**
 * 构造特性上下文轮次注入块
 * 无 featureContext 时返回 null（保持无信封请求的缺省行为不变）；
 * 超长终端快照按上限截断并标注，避免挤占轮次上下文预算。
 * @param envelope 已解析的信封
 */
export function buildFeatureTurnContextBlock(envelope: FeatureEnvelope): string | null {
  const context = envelope.featureContext;
  if (!context) {
    return null;
  }

  /** 注入用上下文副本（避免修改调用方对象） */
  const injectContext: FeatureContext = { ...context };
  if (
    typeof injectContext.terminalSnapshot === 'string' &&
    injectContext.terminalSnapshot.length > TERMINAL_SNAPSHOT_INJECT_LIMIT
  ) {
    injectContext.terminalSnapshot = `${injectContext.terminalSnapshot.slice(
      0,
      TERMINAL_SNAPSHOT_INJECT_LIMIT,
    )}\n…（终端快照已截断）`;
  }
  /** 是否终端域上下文（有模式或快照才注入终端寻址字段） */
  const isTerminalContext =
    injectContext.mode !== undefined || injectContext.terminalSnapshot !== undefined;
  if (!isTerminalContext) {
    delete injectContext.cwd;
    delete injectContext.terminalTitle;
  }
  // info 会话标识仅用于目标终端寻址，不注入模型可见上下文
  delete injectContext.sessionKey;

  return `<feature-context feature="${envelope.featureType}">\n${JSON.stringify(
    injectContext,
    null,
    2,
  )}\n</feature-context>`;
}
