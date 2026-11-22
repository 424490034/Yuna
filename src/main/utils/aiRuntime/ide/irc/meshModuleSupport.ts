// info agents room 内部辅助：隧道记录、待回执记录、退出承诺与帧校验
import type { ModuleExit, ModuleTunnel } from '../services/daemon/unified/module';
import type { MeshState } from './meshProtocolCore';

// info 房间内一条实例隧道
export interface RoomTunnel {
  // info 连接标识（同一 pid 重连时区分）
  connectionId: string;
  // info 实例 pid
  pid: number;
  // info 守护进程侧隧道
  tunnel: ModuleTunnel;
  // info 该实例最近公告的状态（未握手前为 undefined）
  state: MeshState | undefined;
}

// info 待回执的发送记录（回执按 id 路回原发送隧道）
export interface PendingSend {
  // info 原发送隧道
  sender: RoomTunnel;
  // info 目标实例 pid（目标断开时立即失败结算）
  targetPid: number;
}

// info 惰性结算的退出承诺
export interface ExitDeferred {
  // info 退出结果
  promise: Promise<ModuleExit>;
  // info 结算退出
  resolve(exit: ModuleExit): void;
}

// info 创建退出承诺
export function createExitDeferred(): ExitDeferred {
  // info 已结算标记（重复结算幂等）
  let settled = false;
  let resolveFn: (exit: ModuleExit) => void = () => undefined;
  const promise = new Promise<ModuleExit>((resolve) => {
    resolveFn = (exit) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(exit);
    };
  });
  return { promise, resolve: (exit) => resolveFn(exit) };
}

// info 是否为对象记录（过滤非对象上行帧）
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
