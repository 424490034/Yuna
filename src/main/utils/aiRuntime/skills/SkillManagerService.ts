// info Skills 管理器核心业务服务
// info 只读访问 OpenClaw skills（纯文件系统，不依赖 Gateway）
// info 通过 SQLite（SkillManagerStore）存储本地 UI 偏好

import { loadOpenClawSkills, getEnabledSkills } from '../core/skillLoader';
import { SkillManagerStore } from '../../nodeServer/store/ai/skillManager';
import { SkillService } from './SkillService';
import { ClawHubService } from '../../openclaw/gateway/clawhub';
import { aiLogger } from '../../logger';
import type { SkillManagerSkill, SkillManagerListResponse } from './types';
import type { OpenClawSkill } from '../core/types';

// info 获取 Skills 管理器列表（分区 + 偏好叠加）
// info 以 ClawHub CLI 为全量来源（80+），文件系统负载详情
export async function getSkillManagerList(): Promise<SkillManagerListResponse> {
  // info 从文件系统加载已安装技能（含 SKILL.md 详情）
  const rawSkills = await loadOpenClawSkills();
  const rawMap = new Map(rawSkills.map((s) => [s.slug, s]));

  // info 从 ClawHub CLI 获取全部已安装技能
  let clawHubSlugs: string[] = [];
  try {
    const clawHub = new ClawHubService();
    const installed = await clawHub.listInstalled();
    clawHubSlugs = installed.map((item) => item.slug);
  } catch {
    // info ClawHub 失败时降级到文件系统列表
    aiLogger.warn('[SkillManager] ClawHub 列表获取失败，降级到文件系统');
  }

  // info ClawHub 未返回任何结果时降级到文件系统
  if (clawHubSlugs.length === 0) {
    clawHubSlugs = rawSkills.map((s) => s.slug);
  }

  // info 批量读取本地偏好（避免逐条 SQLite 查询）
  const allPrefs = await SkillManagerStore.getAllPreferences();
  const prefMap = new Map(allPrefs.map((p) => [p.slug, p]));

  // info 读取继承开关
  const inheritOpenclaw = await SkillManagerStore.getInherit();

  // info 合并：ClawHub 为全量，文件系统提供详情
  const bundledSkills: SkillManagerSkill[] = [];
  const customSkills: SkillManagerSkill[] = [];

  for (const slug of clawHubSlugs) {
    const raw = rawMap.get(slug);
    const pref = prefMap.get(slug);

    const enabled = pref?.enabled ?? raw?.enabled ?? true;
    const isBundled = raw ? (raw.source === 'managed' || raw.source === 'bundled') : false;

    const skill: SkillManagerSkill = raw
      ? {
          slug: raw.slug,
          name: raw.name,
          description: raw.description,
          enabled,
          source: raw.source,
          isBundled,
          checksum: raw.checksum,
        }
      : {
          slug,
          name: slug,
          description: '',
          enabled,
          source: 'installed' as const,
          isBundled: false,
          checksum: '',
        };

    if (isBundled) {
      bundledSkills.push(skill);
    } else {
      customSkills.push(skill);
    }
  }

  return {
    inheritOpenclaw,
    // info 继承开关关闭时隐藏 OpenClaw 内置（bundled），保留 YuanX 预装（managed）
    bundledSkills: inheritOpenclaw
      ? bundledSkills
      : bundledSkills.filter((s) => s.source !== 'bundled'),
    customSkills,
  };
}

// info 获取继承开关状态
export async function getSkillInheritOpenclaw(): Promise<boolean> {
  return SkillManagerStore.getInherit();
}

// info 设置继承开关
export async function setSkillInheritOpenclaw(inherit: boolean): Promise<void> {
  await SkillManagerStore.setInherit(inherit);
  // info 同步内置 skills 到 SkillStore（影响模型查询）
  await SkillService.syncBundledSkills(inherit);
}

// info 设置单个 Skill 的本地启用/禁用偏好
export async function setSkillLocalEnabled(
  slug: string,
  enabled: boolean,
): Promise<void> {
  await SkillManagerStore.setPreference(slug, enabled);
}

// info 获取单个 Skill 的本地偏好
export async function getSkillLocalEnabled(
  slug: string,
): Promise<boolean | undefined> {
  const pref = await SkillManagerStore.getPreference(slug);
  return pref?.enabled;
}

// info 面向消费者（如 IDE）的继承 Skills 基线：返回平台全局启用的 skills（含 systemPromptFragment）
// info IDE 级启停覆盖由消费方应用（其持有 IDE 设置域），此处仅提供全局基线，保证单向可见
export async function getInheritedSkillsForConsumer(): Promise<OpenClawSkill[]> {
  try {
    return await getEnabledSkills();
  } catch (err) {
    aiLogger.warn(`[SkillManager] 继承 Skills 基线获取失败: ${String(err)}`);
    return [];
  }
}
