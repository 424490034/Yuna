/**
 * 租用实例后台操作状态的共享类型。
 */

// 操作类型
export type RemoteOpKind = 'install' | 'start' | 'status' | 'stop' | 'download' | 'upload';

// 操作状态
export interface RemoteOpState {
  running: boolean;
  kind: RemoteOpKind | null;
  instanceId: number | null;
  // 最近的输出行
  lines: string[];
  error: string | null;
  finishedAt: number | null;
}
