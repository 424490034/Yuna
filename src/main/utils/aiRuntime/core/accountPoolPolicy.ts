/**
 * 轮转池策略（白名单）
 *
 * 口径：
 * - 池 = 同 provider 同端点兄弟账户的 key 集合（鉴权轮转候选）；
 * - 白名单 = 主账户 metadata 显式声明的可用账户集合，仅白名单内账户参与轮转；
 * - 未声明白名单时零变化（全部兄弟账户保持原有候选语义）；
 * - 非法白名单配置视为未声明并给出诊断（避免坏配置扩大故障面）；
 * - 池相关日志禁止输出完整 key（脱敏见 ai/infra/keyPrivacy）。
 */

/** 白名单解析结论 */
export interface RotationAllowlistResolution {
  /** 生效白名单（账户 id 集合）；未声明或配置非法时缺省 */
  allowlist?: ReadonlySet<string>;
  /** 非法配置诊断（合法时缺省） */
  invalidReason?: string;
}

/** 白名单过滤结论 */
export interface RotationAllowlistFilterResult<T> {
  /** 白名单内账户（参与轮转） */
  kept: T[];
  /** 池外账户（不参与轮转） */
  excluded: T[];
}

/**
 * 从账户 metadata 解析轮转白名单（配置期校验一次）
 *
 * 校验口径：必须为非空字符串且无前后空白的账户 id 数组；
 * 非法配置不抛错，视为未声明并返回诊断，由调用方记日志。
 *
 * @param metadata 账户 metadata
 * @returns 白名单解析结论
 */
export function parseRotationKeyAllowlist(
  metadata: { rotationKeyAllowlist?: unknown } | undefined,
): RotationAllowlistResolution {
  const raw = metadata?.rotationKeyAllowlist;
  if (raw === undefined) {
    return {};
  }
  if (!Array.isArray(raw)) {
    return {
      invalidReason: 'rotationKeyAllowlist 必须为账户 id 数组',
    };
  }
  const ids = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string' || entry.length === 0) {
      return {
        invalidReason: 'rotationKeyAllowlist 含非法账户 id（须为非空字符串）',
      };
    }
    if (entry !== entry.trim()) {
      return {
        invalidReason: 'rotationKeyAllowlist 含带前后空白的账户 id',
      };
    }
    ids.add(entry);
  }
  return { allowlist: ids };
}

/**
 * 按白名单过滤轮转候选账户
 *
 * 未声明白名单时全部保留（零变化）；声明白名单时仅白名单内账户保留，
 * 池外账户即使存在于配置也不参与轮转。
 *
 * @param accounts 轮转候选账户
 * @param allowlist 白名单（账户 id 集合；undefined 表示未声明）
 * @returns 过滤结论（kept/excluded）
 */
export function filterRotationAccountsByAllowlist<T extends { id: string }>(
  accounts: readonly T[],
  allowlist: ReadonlySet<string> | undefined,
): RotationAllowlistFilterResult<T> {
  if (!allowlist) {
    return { kept: [...accounts], excluded: [] };
  }
  const kept: T[] = [];
  const excluded: T[] = [];
  for (const account of accounts) {
    if (allowlist.has(account.id)) {
      kept.push(account);
    } else {
      excluded.push(account);
    }
  }
  return { kept, excluded };
}
