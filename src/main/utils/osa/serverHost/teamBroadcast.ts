/**
 * teamBroadcast — 团队任务板更新帧的跨模块广播口（避免 teamCoreBridge 直接依赖 electron IPC）。
 *
 * 主进程在应用启动时通过 setTeamBroadcaster 注入真正的发送实现（teamIpc.broadcastSaTeamEvent），
 * 未注入时（纯单测 / 非 Electron 环境）为空操作。
 */
export type TeamBroadcastFn = (frame: Record<string, unknown>) => void;

/** 当前注入的广播实现 */
let broadcaster: TeamBroadcastFn | null = null;

/** 注入广播实现（main.ts 启动时调用） */
export function setTeamBroadcaster(fn: TeamBroadcastFn | null): void {
  broadcaster = fn;
}

/** 广播一帧（未注入时静默丢弃） */
export function broadcastSaTeamEvent(frame: Record<string, unknown>): void {
  if (!broadcaster) return;
  try {
    broadcaster(frame);
  } catch {
    /* 广播失败不影响主流程 */
  }
}
