// info Skills 管理器核心业务服务
// info 只读访问 OpenClaw skills（纯文件系统，不依赖 Gateway）
// info 通过 SQLite（SkillManagerStore）存储本地 UI 偏好

import {
  loadInstalledSkills,
  loadEnabledInstalledSkills,
} from '../prompt/installedSkills';
import { SkillManagerStore } from '../../nodeServer/store/ai/skillManager';
import { SkillService } from './SkillService';
import { ClawHubService } from '../../openclaw/gateway/clawhub';
import { aiLogger } from '../../logger';
import type { SkillManagerSkill, SkillManagerListResponse } from './types';
import type { OpenClawSkill } from '../core/types';

// info 获取 Skills 管理器列表（分区 + 偏好叠加）
// info 全集 = 文件系统扫描 ∪ ClawHub 已装列表（并集去重）
// info 文件系统保证预装/自装技能不丢；ClawHub 补充仅存在 lock 中的市场技能
/** 列表结果进程级缓存（页面启动即调用；文件系统扫描 + ClawHub 合计可达秒级） */
let listCache: { at: number; response: SkillManagerListResponse } | null = null;
/** 进行中的列表调用（并发请求合流，避免同时 spawn ClawHub/重复扫描） */
let listInFlight: Promise<SkillManagerListResponse> | null = null;
/** 列表缓存时长（毫秒）：短 TTL 只削启动期重复调用，不影响设置页读写新鲜度 */
const LIST_CACHE_TTL_MS = 60_000;

/** 清空列表缓存（安装/卸载/启停写入后调用，保证下次读取新鲜） */
export function invalidateSkillManagerListCache(): void {
  listCache = null;
  listInFlight = null;
}

/**
 * 获取 Skills 管理器列表（缓存 + 并发合流包装）：
 * 首次调用执行全量收集，TTL 窗口内的重复调用直接复用结果。
 */
export function getSkillManagerList(): Promise<SkillManagerListResponse> {
  if (listCache && Date.now() - listCache.at < LIST_CACHE_TTL_MS) {
    return Promise.resolve(listCache.response);
  }
  if (listInFlight) {
    return listInFlight;
  }
  listInFlight = getSkillManagerListUncached()
    .then((response) => {
      listCache = { at: Date.now(), response };
      return response;
    })
    .finally(() => {
      listInFlight = null;
    });
  return listInFlight;
}

/** 全量列表收集（文件系统扫描 ∪ ClawHub 已装列表，并集去重） */
async function getSkillManagerListUncached(): Promise<SkillManagerListResponse> {
  // info 从文件系统加载已安装技能（含 SKILL.md 详情）
  const rawSkills = await loadInstalledSkills();
  const rawMap = new Map(rawSkills.map((s) => [s.slug, s]));

  // info 从 ClawHub CLI 获取已安装技能（lock.json 维度，与文件系统取并集）
  let clawHubSlugs: string[] = [];
  try {
    const clawHub = new ClawHubService();
    const installed = await clawHub.listInstalled();
    clawHubSlugs = installed.map((item) => item.slug);
  } catch {
    // info ClawHub 失败时文件系统全量兜底
    aiLogger.warn('[SkillManager] ClawHub 列表获取失败，降级到文件系统');
  }

  // info 合并全集去重：文件系统在前（保本地技能），ClawHub-only 在后（市场登记未落盘仍可见）
  const allSlugs = [...new Set([...rawSkills.map((s) => s.slug), ...clawHubSlugs])];

  // info 批量读取本地偏好（避免逐条 SQLite 查询）
  const allPrefs = await SkillManagerStore.getAllPreferences();
  const prefMap = new Map(allPrefs.map((p) => [p.slug, p]));

  // info 读取继承开关
  const inheritOpenclaw = await SkillManagerStore.getInherit();

  // info 合并：文件系统提供详情，ClawHub-only slug 走降级形状
  const bundledSkills: SkillManagerSkill[] = [];
  const customSkills: SkillManagerSkill[] = [];

  for (const slug of allSlugs) {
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
  // info 偏好写入后失效列表缓存（下次列表读取拿到最新启停）
  invalidateSkillManagerListCache();
  // info 同步内置 skills 到 SkillStore（影响模型查询）
  await SkillService.syncBundledSkills(inherit);
}

// info 设置单个 Skill 的本地启用/禁用偏好
export async function setSkillLocalEnabled(
  slug: string,
  enabled: boolean,
): Promise<void> {
  await SkillManagerStore.setPreference(slug, enabled);
  // info 偏好写入后失效列表缓存（下次列表读取拿到最新启停）
  invalidateSkillManagerListCache();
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
    return await loadEnabledInstalledSkills();
  } catch (err) {
    aiLogger.warn(`[SkillManager] 继承 Skills 基线获取失败: ${String(err)}`);
    return [];
  }
}
