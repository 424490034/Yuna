/**
 * 技能陈旧检测与重发现缝：插件升级目录替换 / 每轮装配快照漂移时，
 * 为 skill:// 解析提供「宿主持有清单 → 新鲜发现」的替身查找链路。
 *
 * 宿主持有清单 = 每轮 syncProcessSkills 维护的进程快照（即技能注册表真源），
 * 快照即技能清单的唯一来源；
 * 宿主重同步经 setSkillRediscoveryHook 注入（装配侧接线缝），
 * 未注入时按固定清单语义降级（不虚构发现能力）。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { UrlSkillMeta } from './ideUrlRouterTypes';

/**
 * 技能重发现宿主：持有当前清单与可选的重同步回调。
 * skills = 宿主持有清单（每轮刷新的进程快照，即技能注册表）。
 */
export interface SkillRediscoveryHost {
	/** 宿主当前技能清单 */
	skills: readonly UrlSkillMeta[];
	/** 重跑技能发现并返回新鲜清单；缺省 = 固定清单语义 */
	refreshSkills?: () => Promise<readonly UrlSkillMeta[]>;
}

/** 进程级重同步回调（装配侧注入；缺省固定清单语义） */
let skillRediscoveryHook: (() => Promise<readonly UrlSkillMeta[]>) | undefined;

/**
 * 注入技能重同步回调（装配侧接线：重跑技能收集并刷新进程快照后返回新清单）。
 * @param hook 重同步实现；undefined 解除注入
 */
export function setSkillRediscoveryHook(hook: (() => Promise<readonly UrlSkillMeta[]>) | undefined): void {
	skillRediscoveryHook = hook;
}

/**
 * 读取进程级重同步回调。
 * @returns 回调；未注入 undefined
 */
export function getSkillRediscoveryHook(): (() => Promise<readonly UrlSkillMeta[]>) | undefined {
	return skillRediscoveryHook;
}

/**
 * 判断技能文件是否缺失。仅 ENOENT 判缺：EACCES/EIO 无法核查，不下结论。
 * @param filePath 技能指令文件路径
 * @returns 缺失 true
 */
export async function isMissingFile(filePath: string): Promise<boolean> {
	try {
		await fs.stat(filePath);
		return false;
	} catch (error) {
		return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
	}
}

/**
 * 路径的规范化比较形态（分隔符统一；Windows 大小写不敏感归一）。
 * @param input 原始路径
 * @returns 规范化形态
 */
function normalizeForComparison(input: string): string {
	const resolved = path.resolve(input).replace(/\\/g, '/');
	return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * filePath 相对包裹根的根内相对路径；不在根内返回 null。
 * @param root 已规范化的包裹根
 * @param filePath 待判定路径
 * @returns 根内相对路径（'' = 根本身）；逃出 null
 */
function pathInsideRoot(root: string, filePath: string): string | null {
	const relative = path.relative(root, normalizeForComparison(filePath));
	if (!relative) return '';
	if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
	return relative;
}

/**
 * 陈旧技能的替身：优先同包（包裹根路径一致）内同名技能，
 * 其次同包内同相对路径技能（碰撞改名的同技能）；
 * 包路径已变（升级换目录）时按「均为插件技能且同名」近似顶替——
 * 本仓库技能元数据不携带插件 id，以该近似承接插件身份匹配，
 * 替身仍受自身 containRoot 包裹，安全边界不变；
 * 本地技能（无包裹根）只被同名本地技能顶替。
 * @param stale 陈旧技能
 * @param skills 候选清单
 * @returns 替身；无 undefined
 */
export function findStaleSkillStandIn(
	stale: Pick<UrlSkillMeta, 'name' | 'filePath' | 'containRoot'>,
	skills: readonly UrlSkillMeta[],
): UrlSkillMeta | undefined {
	const staleRoot = stale.containRoot ? normalizeForComparison(stale.containRoot) : undefined;
	const staleRelative = staleRoot ? pathInsideRoot(staleRoot, stale.filePath) : undefined;
	let sameRootName: UrlSkillMeta | undefined;
	let samePath: UrlSkillMeta | undefined;
	let relocatedName: UrlSkillMeta | undefined;
	let localName: UrlSkillMeta | undefined;
	for (const candidate of skills) {
		const candidateRoot = candidate.containRoot ? normalizeForComparison(candidate.containRoot) : undefined;
		if (candidateRoot === staleRoot) {
			if (candidate.name === stale.name) {
				sameRootName ??= candidate;
				continue;
			}
			if (
				candidateRoot !== undefined &&
				staleRelative !== undefined &&
				staleRelative !== '' &&
				staleRelative === pathInsideRoot(candidateRoot, candidate.filePath)
			) {
				samePath ??= candidate;
			}
			continue;
		}
		if (staleRoot !== undefined && candidateRoot !== undefined && candidate.name === stale.name) {
			relocatedName ??= candidate;
			continue;
		}
		if (staleRoot === undefined && candidateRoot === undefined && candidate.name === stale.name) {
			localName ??= candidate;
		}
	}
	return sameRootName ?? samePath ?? relocatedName ?? localName;
}

/**
 * 宿主是否需在读取前重发现：仅可重同步宿主参与漂移判定（固定清单保持
 * 持有文件可读）；宿主持有清单 = 每轮
 * syncProcessSkills 刷新的进程快照）——快照中同技能已指向别处 filePath
 * 即判取代（旧目录可能仍在，但注册表已改址）。
 * @param skill 被读技能
 * @param holder 重发现宿主
 * @returns 已取代 true
 */
export function isSkillSuperseded(
	skill: Pick<UrlSkillMeta, 'name' | 'filePath' | 'containRoot'>,
	holder: SkillRediscoveryHost,
): boolean {
	if (holder.refreshSkills === undefined) return false;
	const fresh = findStaleSkillStandIn(skill, holder.skills);
	return fresh !== undefined && fresh.filePath !== skill.filePath;
}

/**
 * 重发现一轮：宿主可重同步时重跑发现（经注入回调，可与每轮装配共享同一次
 * 重同步）；缺省返回宿主当前清单（固定清单语义，不虚构发现能力）。
 * @param holder 重发现宿主
 * @returns 新鲜清单
 */
export async function rediscoverSkills(holder: SkillRediscoveryHost): Promise<readonly UrlSkillMeta[]> {
	if (!holder.refreshSkills) return holder.skills;
	return holder.refreshSkills();
}
