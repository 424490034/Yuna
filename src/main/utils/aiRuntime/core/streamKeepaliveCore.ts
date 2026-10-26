/**
 * streamKeepaliveCore — provider 保活帧语义与续期预算。
 *
 * 心跳帧（SSE 注释帧标记 / ping 事件载荷）仅证明连接存活，不代表模型产出：
 * 在「最近一次真实产出」后的有限预算（空闲超时 × 倍数）内允许续期空闲看门狗截止，
 * 长静默期上游只发心跳的场景不再被误杀；超预算仍按流停滞中止，
 * 防止僵死上游用心跳无限续命卡死的流。
 */

/** 心跳续期预算倍数：真实产出后心跳可续期的窗口 = 空闲超时 × 该倍数 */
export const KEEPALIVE_MAX_IDLE_MULTIPLIER = 3;

/** SSE 注释帧保活标记（SSE 解析器对 comment 心跳帧产出） */
export interface SseKeepaliveMarker {
  sseKeepalive: true;
}

// info 将未知值安全收窄为对象
function toRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

// info 判定 raw 载荷是否为保活语义（SSE 注释帧标记或 ping 事件）
export function isKeepaliveRawValue(rawValue: unknown): boolean {
  const record = toRecord(rawValue);
  if (!record) {
    return false;
  }
  if (record.sseKeepalive === true) {
    return true;
  }
  return record.type === 'ping';
}

// info 判定流 part 是否为 provider 保活帧（raw part 且载荷具保活语义）
export function isKeepalivePart(part: unknown): boolean {
  const record = toRecord(part);
  if (record?.type !== 'raw') {
    return false;
  }
  return isKeepaliveRawValue(record.rawValue);
}

/** 保活续期预算（纯状态，无 IO） */
export interface KeepaliveBudget {
  // info 登记一次真实产出（刷新预算基准）
  noteRealProgress: () => void;
  // info 当前心跳是否允许续期（预算内或看门狗关闭）
  allowsRenewal: () => boolean;
}

// info 创建保活续期预算：idleTimeoutMs ≤ 0 表示看门狗关闭（恒允许，退化为纯透传）
export function createKeepaliveBudget(idleTimeoutMs: number): KeepaliveBudget {
  // info 最近一次真实产出时间戳与是否已有产出（首个真实产出前不续期，保住首事件语义）
  let lastProgressAtMs = 0;
  let sawProgress = false;
  return {
    noteRealProgress: () => {
      sawProgress = true;
      lastProgressAtMs = Date.now();
    },
    allowsRenewal: () => {
      if (!(idleTimeoutMs > 0)) {
        return true;
      }
      if (!sawProgress) {
        return false;
      }
      return (
        Date.now() - lastProgressAtMs <
        idleTimeoutMs * KEEPALIVE_MAX_IDLE_MULTIPLIER
      );
    },
  };
}
