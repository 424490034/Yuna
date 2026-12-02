// info 健康项注册表：句柄式认领，同一项名只能被一个模块上报
// info 重复认领直接抛错（启动期暴露配置错误）；release 后 set 变 no-op（防幽灵复活）

/** 健康状态 */
export type HealthState = 'ready' | 'error' | 'starting';

/** 一条健康上报 */
export interface Health {
  /** 状态 */
  state: HealthState;
  /** 详情（错误时说明原因） */
  detail?: string;
  /** 上报时刻（ISO） */
  at?: string;
}

/** 认领后持有的句柄（能力载体：没句柄就改不了） */
export interface HealthEntry {
  /** 读当前健康 */
  get(): Health | undefined;
  /** 写健康（release 后无效） */
  set(health: Health): void;
  /** 注销该项；此后 set 变成 no-op */
  release(): void;
}

/** 健康项注册表 */
export interface HealthBoard {
  /** 认领一个项名；已被认领时抛错 */
  claim(name: string, initial?: Health): HealthEntry;
  /** 全部健康项快照 */
  readonly all: Readonly<Record<string, Health>>;
  /** 列出已被哪些模块认领的项名（排查用） */
  claimedNames(): string[];
}

/**
 * 创建健康项注册表。
 * @returns 注册表
 */
export function createHealthBoard(): HealthBoard {
  /** 项名 → 当前健康 */
  const entries: Record<string, Health> = {};
  /** 已被认领的项名 */
  const claimed = new Set<string>();

  return {
    claim(name: string, initial?: Health): HealthEntry {
      // info 抛错而非静默覆盖：两个模块报同一项会互相盖掉，启动期就该暴露
      if (claimed.has(name)) {
        throw new Error(`The health entry ${name} is reported by another part`);
      }
      claimed.add(name);
      if (initial) {
        entries[name] = initial;
      }
      /** 句柄是否仍有效 */
      let held = true;
      return {
        get: () => entries[name],
        set(health: Health): void {
          // info release 后残留回调不应重新创建该项
          if (!held) {
            return;
          }
          entries[name] = health;
        },
        release(): void {
          if (!held) {
            return;
          }
          held = false;
          claimed.delete(name);
          delete entries[name];
        },
      };
    },

    get all(): Readonly<Record<string, Health>> {
      return { ...entries };
    },

    claimedNames(): string[] {
      return [...claimed];
    },
  };
}
