/**
 * 供应商服务等级（service tier）类型与族取值纯核心。
 * 按 openai / anthropic / google 三个供应商族分别枚举合法取值，
 * 负责设置值归一与族内钳制判定；无 IO / 无事件，便于单测。
 */

/** 服务等级供应商族（字段位置与取值按族区分） */
export type ServiceTierFamily = 'openai' | 'anthropic' | 'google';

/** 可写入请求体的服务等级取值 */
export type ServiceTier = 'auto' | 'default' | 'flex' | 'scale' | 'priority' | 'ultrafast';

/** 设置值：none 表示省略字段，inherit 仅子代理/顾问使用 */
export type ServiceTierSetting = ServiceTier | 'none' | 'inherit';

/** 按族保存的服务等级映射（缺省表示该族不设置） */
export type ServiceTierByFamily = Partial<Record<ServiceTierFamily, ServiceTier>>;

/** OpenAI 族可选设置值 */
export const SERVICE_TIER_OPENAI_VALUES = [
  'none',
  'auto',
  'default',
  'flex',
  'scale',
  'priority',
  'ultrafast',
] as const;

/** Anthropic 族可选设置值（wire 仅实现 priority 快档） */
export const SERVICE_TIER_ANTHROPIC_VALUES = ['none', 'priority'] as const;

/** Google 族可选设置值 */
export const SERVICE_TIER_GOOGLE_VALUES = ['none', 'flex', 'priority'] as const;

/** 子代理/顾问可选设置值（inherit 跟随主代理当前族取值） */
export const SERVICE_TIER_INHERIT_VALUES = [
  'inherit',
  'none',
  'auto',
  'default',
  'flex',
  'scale',
  'priority',
  'ultrafast',
] as const;

/** OpenAI 族设置值类型 */
export type ServiceTierOpenAISettingValue = (typeof SERVICE_TIER_OPENAI_VALUES)[number];
/** Anthropic 族设置值类型 */
export type ServiceTierAnthropicSettingValue = (typeof SERVICE_TIER_ANTHROPIC_VALUES)[number];
/** Google 族设置值类型 */
export type ServiceTierGoogleSettingValue = (typeof SERVICE_TIER_GOOGLE_VALUES)[number];
/** 子代理/顾问设置值类型 */
export type ServiceTierInheritSettingValue = (typeof SERVICE_TIER_INHERIT_VALUES)[number];

/** 判定运行时值是否为供应商族名 */
export function isServiceTierFamily(value: unknown): value is ServiceTierFamily {
  return value === 'openai' || value === 'anthropic' || value === 'google';
}

/** 取某族的合法设置值列表 */
function familySettingValues(family: ServiceTierFamily): readonly string[] {
  switch (family) {
    case 'openai':
      return SERVICE_TIER_OPENAI_VALUES;
    case 'anthropic':
      return SERVICE_TIER_ANTHROPIC_VALUES;
    case 'google':
      return SERVICE_TIER_GOOGLE_VALUES;
  }
}

/** 判定等级是否被指定供应商族实际实现（none 与未知族恒 false） */
export function isServiceTierForFamily(family: string, tier: unknown): tier is ServiceTier {
  if (tier === 'none' || typeof tier !== 'string') return false;
  if (!isServiceTierFamily(family)) return false;
  return familySettingValues(family).includes(tier);
}

/** 判定运行时值是否为子代理/顾问合法设置值 */
export function isServiceTierInheritSettingValue(
  value: unknown,
): value is ServiceTierInheritSettingValue {
  return (
    typeof value === 'string' &&
    SERVICE_TIER_INHERIT_VALUES.some((tier) => tier === value)
  );
}

/** 设置值转 wire 等级：none / inherit / 空串返回 undefined（表示省略字段） */
export function serviceTierSettingToTier(value: unknown): ServiceTier | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim();
  if (normalized === '' || normalized === 'none' || normalized === 'inherit') {
    return undefined;
  }
  return normalized as ServiceTier;
}
