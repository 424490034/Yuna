/**
 * 鉴权池（健康度 / 冷却 / 会话粘性）
 *
 * 口径：
 * - 同一 provider 可配多个凭据账户；失败账户进入冷却，冷却期内不再被选中；
 * - 优先「会话粘性」：同一会话尽量命中上次成功的账户，减少跨账户的行为漂移；
 * - 全部账户冷却时返回最早解冻的账户（避免直接失败），并标注降级。
 */

/** 池内账户 */
export interface AuthPoolAccount {
  /** 账户 id */
  id: string;
  /** 厂商标识 */
  providerId: string;
  /** 是否启用 */
  enabled?: boolean;
}

/** 健康记录 */
export interface AuthHealthRecord {
  /** 连续失败次数 */
  failures: number;
  /** 冷却截止时间（毫秒） */
  cooldownUntil: number;
  /** 最近一次成功时间（毫秒） */
  lastSuccessAt: number;
}

/** 选择结论 */
export interface AuthSelection {
  /** 选中的账户 id（无可用账户时缺省） */
  accountId?: string;
  /** 是否处于降级（全部冷却时强制选最早解冻账户） */
  degraded: boolean;
  /** 说明 */
  message: string;
}

/** 默认冷却基数（毫秒） */
export const AUTH_COOLDOWN_BASE_MS = 30_000;

/** 最大冷却（毫秒） */
export const AUTH_COOLDOWN_MAX_MS = 10 * 60_000;

/** 鉴权池 */
export interface AuthPool {
  /** 注册账户 */
  register(account: AuthPoolAccount): void;
  /** 记录成功 */
  markSuccess(accountId: string, now?: number): void;
  /** 记录失败并进入冷却（指数退避，封顶） */
  markFailure(accountId: string, now?: number): AuthHealthRecord;
  /** 选择账户（优先会话粘性账户；可排除本轮已尝试账户） */
  select(input: {
    affinityAccountId?: string;
    now?: number;
    excludeAccountIds?: readonly string[];
  }): AuthSelection;
  /** 查询账户（按 id 读取池内注册信息；未注册返回 undefined） */
  getAccount(accountId: string): AuthPoolAccount | undefined;
  /** 读取健康记录 */
  health(accountId: string): AuthHealthRecord;
  /** 清空 */
  clear(): void;
}

/**
 * 计算冷却时长（指数退避）
 *
 * @param failures 连续失败次数
 * @returns 冷却毫秒
 */
export function cooldownFor(failures: number): number {
  const exponent = Math.max(0, failures - 1);
  return Math.min(AUTH_COOLDOWN_MAX_MS, AUTH_COOLDOWN_BASE_MS * 2 ** exponent);
}

/**
 * 创建鉴权池
 *
 * @returns 鉴权池实例
 */
export function createAuthPool(): AuthPool {
  const accounts = new Map<string, AuthPoolAccount>();
  const healthMap = new Map<string, AuthHealthRecord>();

  /** 读取或初始化健康记录 */
  const healthOf = (accountId: string): AuthHealthRecord => {
    const existing = healthMap.get(accountId);
    if (existing) {
      return existing;
    }
    const created: AuthHealthRecord = { failures: 0, cooldownUntil: 0, lastSuccessAt: 0 };
    healthMap.set(accountId, created);
    return created;
  };

  /** 判定账户当前是否可用 */
  const available = (account: AuthPoolAccount, now: number): boolean => {
    if (account.enabled === false) {
      return false;
    }
    return healthOf(account.id).cooldownUntil <= now;
  };

  return {
    /** 注册账户 */
    register(account: AuthPoolAccount): void {
      accounts.set(account.id, account);
      healthOf(account.id);
    },
    /** 记录成功 */
    markSuccess(accountId: string, now = Date.now()): void {
      const record = healthOf(accountId);
      record.failures = 0;
      record.cooldownUntil = 0;
      record.lastSuccessAt = now;
    },
    /** 记录失败并进入冷却 */
    markFailure(accountId: string, now = Date.now()): AuthHealthRecord {
      const record = healthOf(accountId);
      record.failures += 1;
      record.cooldownUntil = now + cooldownFor(record.failures);
      return { ...record };
    },
    /** 选择账户 */
    select(input: {
      affinityAccountId?: string;
      now?: number;
      excludeAccountIds?: readonly string[];
    }): AuthSelection {
      const now = input.now ?? Date.now();
      const excluded = new Set(input.excludeAccountIds ?? []);
      const enabled = [...accounts.values()].filter(
        (account) => account.enabled !== false && !excluded.has(account.id),
      );
      if (enabled.length === 0) {
        return { degraded: false, message: '鉴权池为空或全部禁用' };
      }

      // info 会话粘性优先：粘性账户健康时直接命中
      if (input.affinityAccountId && !excluded.has(input.affinityAccountId)) {
        const sticky = accounts.get(input.affinityAccountId);
        if (sticky && available(sticky, now)) {
          return {
            accountId: sticky.id,
            degraded: false,
            message: '命中会话粘性账户',
          };
        }
      }

      // info 其余按最近成功时间优先，其次注册顺序
      const healthy = enabled
        .filter((account) => available(account, now))
        .sort((left, right) => healthOf(right.id).lastSuccessAt - healthOf(left.id).lastSuccessAt);
      if (healthy.length > 0) {
        return { accountId: healthy[0].id, degraded: false, message: '选择健康账户' };
      }

      // info 全部冷却：选最早解冻账户，明确标注降级
      const earliest = enabled.sort(
        (left, right) => healthOf(left.id).cooldownUntil - healthOf(right.id).cooldownUntil,
      )[0];
      return {
        accountId: earliest.id,
        degraded: true,
        message: `全部账户冷却中，降级使用最早解冻账户（剩余 ${Math.max(0, healthOf(earliest.id).cooldownUntil - now)}ms）`,
      };
    },
    /** 查询账户 */
    getAccount(accountId: string): AuthPoolAccount | undefined {
      return accounts.get(accountId);
    },
    /** 读取健康记录 */
    health(accountId: string): AuthHealthRecord {
      return { ...healthOf(accountId) };
    },
    /** 清空 */
    clear(): void {
      accounts.clear();
      healthMap.clear();
    },
  };
}
