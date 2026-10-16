// info SuspendController：空闲挂起单锁两态（Active⇄Dormant）
// info 安全门禁：回合进行中（turnActive）或等待权限审批（hasPendingPermissions）绝不挂起——
// info 否则 idle 定时器会在回合中途杀掉 reader，回合永远卡 Running
// info 单锁：挂起判定与状态迁移在同一闭包内完成，重复 tick 防重入（杜绝 TOCTOU）

// info 控制器依赖（kill/wake 由 service 层注入：kill=杀进程树，wake=重 spawn+resume+reconcile）
export interface SuspendDeps {
  // info 空闲阈值（ms）
  idleTtlMs: number;
  // info 挂起动作（杀进程树，由 service 注入）
  kill: () => Promise<void>;
  // info 唤醒动作（重 spawn+握手+resume，由 service 注入）
  wake?: () => Promise<void>;
  // info 是否存在挂起权限请求
  hasPendingPermissions: () => boolean;
  // info 状态变化回调（推送渲染层徽标）
  onStateChange: (state: 'active' | 'suspending' | 'dormant') => void;
}

// info tick 结果：kept 保持 / suspended 已挂起
export type TickResult = 'kept' | 'suspended';

// info 创建挂起控制器（单实例对应单会话）
export function createSuspendController(deps: SuspendDeps): {
  // info 回合开始（turnActive 门禁开启）
  notifyTurnStart: () => void;
  // info 回合结束（turnActive 门禁关闭 + 活动时间刷新）
  notifyTurnEnd: () => void;
  // info 活动信号（用户交互/权限到达，重置空闲计时）
  bumpActivity: () => void;
  // info 空闲扫描（service 层 1min tick 调用，now 可注入）
  tick: (now: number) => Promise<TickResult>;
  // info forceSuspend：并发 LRU 驱逐时强制挂起（忽略空闲阈值）
  forceSuspend: () => Promise<void>;
  // info markActive：唤醒/重启成功后重置为 active
  markActive: () => void;
  // info 是否处于挂起态
  isDormant: () => boolean;
  // info 是否处于挂起中（防重入窗口）
  isSuspending: () => boolean;
} {
  // info 上次活动时间（epoch ms）
  let lastActivityAt = Date.now();
  // info 回合进行中标记
  let turnActive = false;
  // info 状态：active（含 connecting）/ suspending / dormant
  let state: 'active' | 'suspending' | 'dormant' = 'active';

  return {
    // info 回合开始：turnActive 置位并刷新活动时间
    notifyTurnStart: () => {
      turnActive = true;
      lastActivityAt = Date.now();
    },
    // info 回合结束：turnActive 复位并刷新活动时间
    notifyTurnEnd: () => {
      turnActive = false;
      lastActivityAt = Date.now();
    },
    // info 活动信号：重置空闲计时
    bumpActivity: () => {
      lastActivityAt = Date.now();
    },
    // info 空闲扫描：门禁链（回合中/权限等待/已挂起/挂起中任一命中即 kept）
    tick: async (now: number): Promise<TickResult> => {
      if (turnActive || state !== 'active' || deps.hasPendingPermissions()) {
        return 'kept';
      }
      if (now - lastActivityAt <= deps.idleTtlMs) {
        return 'kept';
      }
      // info 进入挂起态（单锁：重复 tick 在状态检查处被拦截）
      state = 'suspending';
      deps.onStateChange('suspending');
      try {
        await deps.kill();
      } catch {
        // info kill 失败仍进入 dormant（进程可能已退出，唤醒路径兜底重建）
      }
      state = 'dormant';
      deps.onStateChange('dormant');
      return 'suspended';
    },
    // info 强制挂起：忽略空闲阈值与权限门禁（并发 LRU 驱逐主动腾位）；单锁防重入
    forceSuspend: async (): Promise<void> => {
      if (state !== 'active') {
        return;
      }
      state = 'suspending';
      deps.onStateChange('suspending');
      try {
        await deps.kill();
      } catch {
        // info kill 失败仍进入 dormant（进程可能已退出，唤醒路径兜底重建）
      }
      state = 'dormant';
      deps.onStateChange('dormant');
    },
    // info 唤醒后重置为 active 并刷新活动时间
    markActive: () => {
      state = 'active';
      lastActivityAt = Date.now();
    },
    // info 挂起态查询
    isDormant: () => state === 'dormant',
    // info 挂起中查询
    isSuspending: () => state === 'suspending',
  };
}
