// info warmup pill 状态解析：由预热状态 + 触发态推导 pill 的 loading/clickable
// info dormant/failed 且可触发 → 可点击唤醒；pending 或触发中 → 转圈；ready → 只读

// info 预热状态
export type WarmupStatus = 'dormant' | 'pending' | 'ready' | 'failed';

// info pill 状态
export interface WarmupPillState {
  // info 是否转圈
  loading: boolean;
  // info 是否可点击唤醒
  clickable: boolean;
}

// info 解析 warmup pill 状态
export function resolveWarmupPillState(input: {
  status: WarmupStatus;
  triggering: boolean;
  canTrigger: boolean;
}): WarmupPillState {
  const loading = input.triggering || input.status === 'pending';
  const wakeable = input.status === 'dormant' || input.status === 'failed';
  return { loading, clickable: !loading && wakeable && input.canTrigger };
}
