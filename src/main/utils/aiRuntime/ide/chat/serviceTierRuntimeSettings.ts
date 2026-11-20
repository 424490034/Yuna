/**
 * 服务等级运行时设置读取：主代理按族等级 + 子调用/顾问单值继承设置。
 *
 * 口径：
 * - 主代理读取 agent.serviceTier（旧标量自动迁移为按族映射）；
 * - 子调用/顾问读取各自单值设置，非法值按 inherit 处理；
 * - 读取失败返回空映射与 inherit，不抛错。
 */

import { coerceServiceTierByFamily } from '../../core/serviceTierCore';
import type { ServiceTierByFamily, ServiceTierInheritSettingValue } from '../../core/serviceTierTypes';
import { readInheritSetting } from '../../core/serviceTierInheritCore';
import { readIdeYunaAgentSettings } from './ideYunaSettingsStore';

/** 服务等级运行时设置快照 */
export interface ServiceTierRuntimeSettings {
  /** 主代理按族选择 */
  main: ServiceTierByFamily;
  /** 子调用单值设置 */
  subagent: ServiceTierInheritSettingValue;
  /** 顾问单值设置 */
  advisor: ServiceTierInheritSettingValue;
}

/**
 * 读取服务等级运行时设置。
 * @returns 主代理按族映射与子调用/顾问设置
 */
export function readServiceTierRuntimeSettings(): ServiceTierRuntimeSettings {
  const agent = readIdeYunaAgentSettings();
  return {
    main: coerceServiceTierByFamily(agent.serviceTier) ?? {},
    subagent: readInheritSetting(agent.serviceTierSubagent),
    advisor: readInheritSetting(agent.serviceTierAdvisor),
  };
}
