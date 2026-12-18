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
	/** 把重指清单回写持有者（后续读取与派生会话沿用新清单） */
	replaceSkills?: (skills: readonly UrlSkillMeta[]) => void | Promise<void>;
	/** 以给定发现函数合流并发重发现；缺省走进程级 in-flight 合流 */
	shareRediscovery?: (rediscover: () => Promise<readonly UrlSkillMeta[]>) => Promise<readonly UrlSkillMeta[]>;
	/** 重发现前清理插件根/能力缓存（陈旧目录不得被缓存顶回） */
	clearCaches?: () => void;
	/** 全量技能重发现（固定清单无法原地刷新时的兜底发现） */
	loadSkills?: () => Promise<readonly UrlSkillMeta[]>;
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
 * 装配侧可选重发现能力（固定清单重指回写 / 缓存清理 / 全量发现兜底的注入缝；
 * 波次2在装配侧接线，宿主缺省不带这些字段 = 原语义不变）。
 */
export interface SkillRediscoveryCapabilities {
	/** 把重指清单回写持有者（对应宿主字段） */
	replaceSkills?: SkillRediscoveryHost['replaceSkills'];
	/** 重发现前清理插件根/能力缓存（对应宿主字段） */
	clearCaches?: SkillRediscoveryHost['clearCaches'];
	/** 全量技能重发现（对应宿主字段） */
	loadSkills?: SkillRediscoveryHost['loadSkills'];
}

/** 进程级注入的重发现能力（装配侧接线；缺省 undefined = 不提供） */
let skillRediscoveryCapabilities: SkillRediscoveryCapabilities | undefined;

/**
 * 注入技能重发现能力（装配侧接线缝；contextRediscoveryHost 构建宿主时并入）。
 * @param capabilities 能力集合；undefined 解除注入
 */
export function setSkillRediscoveryCapabilities(capabilities: SkillRediscoveryCapabilities | undefined): void {
	skillRediscoveryCapabilities = capabilities;
}

/**
 * 读取进程级注入的重发现能力。
 * @returns 能力集合；未注入 undefined
 */
export function getSkillRediscoveryCapabilities(): SkillRediscoveryCapabilities | undefined {
	return skillRediscoveryCapabilities;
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
	const staleRelative =
		staleRoot && stale.filePath ? pathInsideRoot(staleRoot, stale.filePath) : undefined;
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
				candidate.filePath !== undefined &&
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
	skill: Pick<UrlSkillMeta, 'name' | 'filePath' | 'containRoot' | 'inlineContent'>,
	holder: SkillRediscoveryHost,
): boolean {
	if (holder.refreshSkills === undefined) return false;
	const fresh = findStaleSkillStandIn(skill, holder.skills);
	return (
		fresh !== undefined &&
		(fresh.filePath !== skill.filePath || fresh.inlineContent !== skill.inlineContent)
	);
}

/**
 * 进程级 in-flight 重发现合流表：以发现函数为键，
 * 并发 miss 共享同一次发现（同一重同步回调 / 同一全量发现函数只跑一轮）。
 */
const inFlightRediscoveries = new Map<object, Promise<readonly UrlSkillMeta[]>>();

/** 未知名重发现最小间隔：拼写错误循环读只按间隔重扫，避免每次 miss 全量发现 */
const UNKNOWN_SKILL_REDISCOVERY_INTERVAL_MS = 2_000;

/** 下一次未知名重发现最早可开始的毫秒时间戳 */
let nextUnknownSkillRediscoveryAt = 0;

/** 重置未知名重发现节流窗口（测试与诊断用） */
export function resetUnknownSkillRediscoveryWindow(): void {
	nextUnknownSkillRediscoveryAt = 0;
}

/**
 * 合流执行一轮发现：同键（发现函数）并发调用共享同一 in-flight promise，
 * 结束（含失败）即清理，后续 miss 重新发起。
 * @param key 合流键（发现函数身份）
 * @param run 发现实现
 * @returns 发现结果
 */
function coalescedDiscovery(key: object, run: () => Promise<readonly UrlSkillMeta[]>): Promise<readonly UrlSkillMeta[]> {
	const existing = inFlightRediscoveries.get(key);
	if (existing) return existing;
	const pass = run().finally(() => {
		inFlightRediscoveries.delete(key);
	});
	inFlightRediscoveries.set(key, pass);
	return pass;
}

/**
 * 固定清单重指：文件仍在的项原样保留；文件缺失的项以新鲜发现中的替身顶替，
 * 冲突改名的替身沿用清单既有名字（prompt 已用该名渲染，保持寻址稳定）。
 * @param held 宿主固定清单
 * @param discovered 全量重发现的新鲜清单
 * @returns 重指后的清单
 */
async function rePointFixedList(
	held: readonly UrlSkillMeta[],
	discovered: readonly UrlSkillMeta[],
): Promise<UrlSkillMeta[]> {
	const repointed: UrlSkillMeta[] = [];
	for (const skill of held) {
		// info 内联技能无磁盘目录：无需文件 stat，原样保留
		if (skill.inlineContent !== undefined && !skill.filePath && !skill.baseDir) {
			repointed.push(skill);
			continue;
		}
		if (skill.filePath && !(await isMissingFile(skill.filePath))) {
			repointed.push(skill);
			continue;
		}
		const fresh = findStaleSkillStandIn(skill, discovered);
		if (fresh) repointed.push(fresh.name === skill.name ? fresh : { ...fresh, name: skill.name });
	}
	return repointed;
}

/**
 * 一轮重发现：先清插件根/能力缓存；可重同步宿主原地刷新（持有者自更新，
 * 无需回写）；固定清单宿主走全量重发现兜底——发现经进程级合流，
 * 重指按各自持有清单执行并回写持有者。
 * @param holder 重发现宿主
 * @returns 新鲜清单
 */
async function runRediscoveryPass(holder: SkillRediscoveryHost): Promise<readonly UrlSkillMeta[]> {
	// info 重发现前清理缓存：插件根/能力缓存不得把陈旧目录顶回
	holder.clearCaches?.();
	// info 可重同步宿主：原地刷新即完成（清单/prompt/进程快照随持有者更新）
	if (holder.refreshSkills) return holder.refreshSkills();
	// info 无全量发现能力：维持固定清单语义（不虚构发现能力）
	if (!holder.loadSkills) return holder.skills;
	// info 全量重发现兜底：发现合流共享，重指按本宿主清单执行并回写
	const discovered = await coalescedDiscovery(holder.loadSkills, holder.loadSkills);
	const repointed = await rePointFixedList(holder.skills, discovered);
	await holder.replaceSkills?.(repointed);
	return repointed;
}

/**
 * 重发现一轮：宿主自带合流器时交由其合流（并发 miss 共享一次重发现）；
 * 否则走进程级 in-flight 合流——同一重同步回调的并发 miss 只触发一次刷新；
 * 无可重同步/全量发现能力时返回宿主当前清单（固定清单语义）。
 * @param holder 重发现宿主
 * @returns 新鲜清单
 */
export function rediscoverSkills(holder: SkillRediscoveryHost): Promise<readonly UrlSkillMeta[]> {
	// info 宿主自带合流器：并发 miss 交由持有者合流（装配侧可按会话粒度定制）
	if (holder.shareRediscovery) return holder.shareRediscovery(() => runRediscoveryPass(holder));
	// info 固定清单（无可重同步/全量发现能力）：直接返回持有清单
	if (!holder.refreshSkills && !holder.loadSkills) return Promise.resolve(holder.skills);
	// info 进程级 in-flight 合流：同一重同步回调的并发 miss 共享一次刷新
	if (holder.refreshSkills) return coalescedDiscovery(holder.refreshSkills, () => runRediscoveryPass(holder));
	return runRediscoveryPass(holder);
}

/**
 * 未知名对应的重发现：清单里没有任何技能拥有该名时触发，
 * 以发现函数为合流键——在途发现恒加入（并发 miss 共享同一轮），
 * 否则按 2 秒窗口节流；固定清单（无重同步/全量发现能力）不发现。
 * @param holder 重发现宿主
 * @returns 新鲜清单；窗口内或固定清单返回持有清单
 */
export function rediscoverSkillsForUnknownName(
	holder: SkillRediscoveryHost,
): Promise<readonly UrlSkillMeta[]> {
	const discovery = holder.refreshSkills ?? holder.loadSkills;
	// info 固定清单：不虚构发现能力
	if (!discovery) return Promise.resolve(holder.skills);
	// info 已有在途发现：并入并共享结果（不受节流窗口限制）
	if (inFlightRediscoveries.has(discovery)) return rediscoverSkills(holder);
	const now = Date.now();
	if (now < nextUnknownSkillRediscoveryAt) return Promise.resolve(holder.skills);
	nextUnknownSkillRediscoveryAt = now + UNKNOWN_SKILL_REDISCOVERY_INTERVAL_MS;
	return rediscoverSkills(holder);
}

/**
 * 命名空间段安全化：非名字字符折叠为 `-` 并去首尾 `-`（命名空间经
 * skill://<ns>/<name> 寻址，须为单段 token）。
 * @param raw 原始段
 * @returns 安全化段；空串表示不可用
 */
function sanitizeNamespaceSegment(raw: string): string {
	return raw.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '');
}

/**
 * 技能的命名空间来源：包裹根目录名（插件包根即身份）优先；
 * 否则路径派生——`<root>/skills/<任意层级>/SKILL.md` 取拥有 skills/ 的目录段，
 * `<root>/<skill>/SKILL.md` 取技能目录的上级段；点开头段（隐藏目录）不作名。
 * @param skill 技能元数据
 * @returns 命名空间；不可派生 undefined
 */
function skillNamespaceOf(skill: UrlSkillMeta): string | undefined {
	// info 包裹根目录名优先（插件包根即身份，路径换代不改名）
	if (skill.containRoot) {
		const fromRoot = sanitizeNamespaceSegment(path.basename(path.resolve(skill.containRoot)));
		if (fromRoot && !fromRoot.startsWith('.')) return fromRoot;
	}
	// info 内联技能无磁盘路径：不参与路径派生命名空间
	if (!skill.filePath) return undefined;
	// info 路径派生：拥有 skills/ 的目录段，否则技能目录的上级段
	const segments = skill.filePath.replace(/\\/g, '/').split('/');
	const skillsIndex = segments.lastIndexOf('skills');
	const pathRoot = skillsIndex > 0 ? segments[skillsIndex - 1] : segments[segments.length - 3];
	if (pathRoot) {
		const safe = sanitizeNamespaceSegment(pathRoot);
		if (safe && !safe.startsWith('.')) return safe;
	}
	return undefined;
}

/**
 * 认领目标名：已被占用则追加 `~N` 去重（命名空间名仍可经
 * skill://<ns>/<name~N> 寻址）。
 * @param skill 待改名技能
 * @param desired 期望名
 * @param taken 已占用名字集合（就地登记）
 * @returns 改名后的技能（名字未变时返回原对象）
 */
function claimUniqueName(
	skill: UrlSkillMeta,
	desired: string,
	taken: Set<string>,
): UrlSkillMeta {
	let name = desired;
	for (let n = 2; taken.has(name); n += 1) name = `${desired}~${n}`;
	taken.add(name);
	return name === skill.name ? skill : { ...skill, name };
}

/**
 * 碰撞命名空间分配：多来源同名技能按 containRoot/路径派生 `<ns>/<name>` 名，
 * 碰撞各方均改写为命名空间名并回写元数据（协议侧 skill://<ns>/<name> 可寻址）；
 * 已含 `/` 的名字只做 `~N` 去重；派生失败项保留原名（先到者）并以 `~N` 去重。
 * 返回新数组，不改写入参对象。
 * @param skills 技能清单
 * @returns 改名后的清单
 */
export function assignSkillNamespaces(skills: readonly UrlSkillMeta[]): UrlSkillMeta[] {
	// info 按名字分组统计碰撞
	const byName = new Map<string, UrlSkillMeta[]>();
	for (const skill of skills) {
		const group = byName.get(skill.name);
		if (group) group.push(skill);
		else byName.set(skill.name, [skill]);
	}
	// info 占用名起点 = 无碰撞项的名字（碰撞项自身的名字不算被占）
	const taken = new Set(
		skills.filter((skill) => (byName.get(skill.name)?.length ?? 0) < 2).map((skill) => skill.name),
	);
	return skills.map((skill) => {
		const group = byName.get(skill.name);
		// info 无碰撞：原样保留
		if (!group || group.length < 2) return skill;
		// info 已命名空间名（含 /）：协议侧仅跨 host + 一段路径，只做 ~N 去重
		if (skill.name.includes('/')) return claimUniqueName(skill, skill.name, taken);
		// info 按包裹根/路径派生命名空间；派生失败保留原名（先到者）
		const ns = skillNamespaceOf(skill);
		if (!ns) return claimUniqueName(skill, skill.name, taken);
		return claimUniqueName(skill, `${ns}/${skill.name}`, taken);
	});
}
