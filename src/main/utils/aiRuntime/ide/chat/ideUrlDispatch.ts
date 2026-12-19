/**
 * read/write 工具的内部 URL 分流执行层（IDE 模式装配 urlSession 后激活）。
 *
 * read：URL 身份识别 → normalize → canResolve → split 剥读选择器 →
 *       resource 读（skill:// 加 provenance 前缀）或 file-backed locate 走原管道。
 *       读分流不设开关门（读协议 skill:// 等始终可路由；激活由调用方 urlSession 装配控制）。
 * write：writeTarget → peelWriteSelector → writeTier（policyKey 审批）→
 *        plan/ask/debug 拒写（scope 门；device 档放行但收窄到挂载集，
 *        由设备档位门按 payload 送审）→ router.write → xdevApproved 打标透传。
 *        写分流保持开关门控（变更类操作随 agent.xdevTools 灰度）。
 *
 * 非 URL 输入返回 null，调用方走原文件管道（官方契约零影响）。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

// info dispatch 层结构化日志（错误路径 + 审批拒绝；URL 脱敏后落盘）
import { aiLogger } from '../../../logger';
import { IdeUrlRouter } from './ideUrlRouterCore';
import type {
	InternalWriteResult,
	ResolveContext,
	SchemeWriteScope,
	UrlRemoteSearchQuery,
	UrlRemoteSearchResult,
	UrlRuleMeta,
	UrlSkillMeta,
	UrlToolContext,
	UrlToolTier,
	WriteContext,
} from './ideUrlRouterTypes';
import { parseInternalUrl } from './ideUrlParseCore';
import { parseXdUrl, XD_URL_PREFIX } from './ideToolLoadModeCore';
import { urlApprovalMatchFields } from '../../core/tools/approvalTargets';
import {
	hasMatchingAskRule,
	resolveEffectiveToolPermissionRules,
	resolveToolPermissionFromRules,
} from './toolPermissionRuleEngine';
import type { InteractionSafetySettings } from './toolPermissionRuleEngine';

/** URL 写审批门动作（fail-closed 语义） */
export type UrlWriteGateAction = 'pass' | 'ask' | 'reject';

/**
 * URL 写审批门判定（fail-closed，与 MCP 工具门同语义）：
 * 一级规则 deny → reject；allow → pass；
 * 执行策略「总是允许」且无显式 ask 规则 → pass；
 * 其余（规则无命中 / 命中 ask）→ ask（挂审批卡，绝不静默放行）。
 * 规则匹配按目标 URL 的归一字段入引擎（写类规则可按 path glob/后缀命中）。
 * @param input 安全设置快照 + policyKey（xd://<device> 或 scheme 名）+ 目标 URL（可缺省）
 * @returns 门动作
 */
export function resolveUrlWriteGateAction(input: {
	safety: InteractionSafetySettings;
	policyKey: string;
	url?: string;
}): UrlWriteGateAction {
	const { safety, policyKey, url } = input;
	// info 目标 URL 入规则引擎匹配字段（归一形态 path；缺省空字段保持旧行为）
	const call = {
		name: policyKey,
		arguments: url !== undefined ? urlApprovalMatchFields(url) : ({} as Record<string, unknown>),
	};
	const rules = resolveEffectiveToolPermissionRules(safety);
	const perm = resolveToolPermissionFromRules(call, rules, {
		avoidPermissionPrompts: safety.shouldAvoidPermissionPrompts,
	});
	if (perm === 'deny') return 'reject';
	if (perm === 'allow') return 'pass';
	// info 执行策略「总是允许」与 MCP 门一致放行（仅显式 ask 规则优先）
	if (!hasMatchingAskRule(call, rules) && safety.shellPermissionMode === 'always') return 'pass';
	return 'ask';
}

/** plan/ask 模式仍放行的写类别（sandbox scratch + 协调面；reply 档不改工作区同放行；device 档另走设备档位门） */
const PLAN_ALLOWED_SCOPES: ReadonlySet<SchemeWriteScope> = new Set(['sandbox', 'coordination', 'reply']);

/** 图片扩展名集合（read 图片通道判定；yuna read 走文本管道，图片给协商提示） */
const IMAGE_EXTS: ReadonlySet<string> = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.svg']);

/** URL 写执行详情（调用方观察面：reply 档写的用户可见回复正文 + handler 无价值标记） */
export interface IdeUrlWriteDetails {
	/** reply 档写（out:// 等）的回复正文：装配侧据此注入转录为 assistant 文本 */
	reply?: string;
	/** handler 结果的无价值标记（工具卡不展示；渲染抑制由渲染层消费） */
	useless?: boolean;
}

/** 线程 out:// 回复注入器（threadId → 注入回调；回合装配时注册，轮末/会话结束清除） */
const outReplyInjectors = new Map<string, (reply: string) => void>();

/**
 * 注入 out:// 用户可见回复的线程级回调（装配侧接线缝）。
 * @param threadId 会话线程 id（缺失不登记）
 * @param injector 注入实现；undefined 解除登记
 */
export function setOutReplyInjector(
	threadId: string | undefined,
	injector: ((reply: string) => void) | undefined,
): void {
	if (!threadId) return;
	if (injector) outReplyInjectors.set(threadId, injector);
	else outReplyInjectors.delete(threadId);
}

/**
 * 该线程是否已登记回复注入器（命令通道据此决定回复正文是否回显进工具结果）。
 * @param threadId 会话线程 id
 * @returns 已登记 true
 */
export function hasOutReplyInjector(threadId: string | undefined): boolean {
	return threadId !== undefined && outReplyInjectors.has(threadId);
}

/**
 * 投递 reply 档写的回复正文：空白不投递；线程未登记注入器时丢弃。
 * @param threadId 会话线程 id
 * @param reply 回复正文
 * @returns 实际投递 true
 */
export function deliverOutReply(threadId: string | undefined, reply: string): boolean {
	if (!threadId || reply.trim().length === 0) return false;
	const injector = outReplyInjectors.get(threadId);
	if (!injector) return false;
	injector(reply);
	return true;
}

/**
 * 解除线程回复注入器：仅当仍是本轮回登记的实现时才摘除。
 * 轮次回退重跑会由重跑轮重新登记；上一轮 finally 盲删会把重跑轮的在途注册一并摘掉。
 * @param threadId 会话线程 id
 * @param injector 本轮登记的注入实现
 */
export function releaseOutReplyInjector(threadId: string | undefined, injector: (reply: string) => void): void {
	if (!threadId) return;
	if (outReplyInjectors.get(threadId) === injector) outReplyInjectors.delete(threadId);
}

/**
 * dispatch 层日志用 scheme（无 scheme 形态回退 unknown）。
 * @param rawPath 模型传入目标
 * @returns 小写 scheme
 */
function schemeOfTarget(rawPath: string): string {
	return /^([a-z][a-z0-9+.-]*):\/\//i.exec(rawPath)?.[1]?.toLowerCase() ?? 'unknown';
}

/**
 * 日志用目标脱敏形态：只保留 scheme + 路径前缀，query/fragment 一律不落日志。
 * @param rawPath 模型传入目标
 * @returns 脱敏后的短目标串
 */
function redactUrlForLog(rawPath: string): string {
	const match = /^([a-z][a-z0-9+.-]*):\/\/([^?#]*)/i.exec(rawPath);
	if (!match) return rawPath.slice(0, 48);
	const scheme = match[1];
	const pathname = match[2] ?? '';
	return pathname.length > 32 ? `${scheme}://${pathname.slice(0, 32)}...` : `${scheme}://${pathname}`;
}

/**
 * 剥掉错误文本里 URL 的 query 段（敏感参数不落日志；无 query 的 URL 原样保留）。
 * @param text 原始错误文本
 * @returns query 已脱敏的文本
 */
function redactUrlQueries(text: string): string {
	return text.replace(/([a-z][a-z0-9+.-]*:\/\/[^\s?#]*)\?[^\s)'"]+/gi, '$1?...');
}

/**
 * dispatch 层结构化失败日志（scheme + operation + error；目标串与 query 均脱敏）。
 * @param input 失败上下文
 */
function logUrlDispatchFailure(input: { rawPath: string; operation: 'read' | 'write'; error: string }): void {
	aiLogger.warn('[ide-url] dispatch failure', {
		scheme: schemeOfTarget(input.rawPath),
		operation: input.operation,
		error: redactUrlQueries(input.error),
		target: redactUrlForLog(input.rawPath),
	});
}

/** 行选择器分片（`1-50` / `12` / `30+5` / `-20`） */
interface LineRange {
	/** 起始行（1-based） */
	start: number;
	/** 结束行（含；缺省单行） */
	end: number;
}

/**
 * 解析行范围选择器分片（含 `-N` 尾部语义由调用方处理）。
 * @param chunk 分片文本
 * @param totalLines 总行数（尾部 -N 用）
 * @returns 范围列表；不可解析 null
 */
function parseRangeChunk(chunk: string, totalLines: number): LineRange[] | null {
	// info 尾部 -N：最后 N 行
	const tail = /^-(\d+)$/.exec(chunk);
	if (tail) {
		const count = Number(tail[1]);
		return [{ start: Math.max(1, totalLines - count + 1), end: totalLines }];
	}
	const ranges: LineRange[] = [];
	for (const part of chunk.split(',')) {
		const piece = part.trim();
		// info 单行：12
		const single = /^(\d+)$/.exec(piece);
		if (single) {
			ranges.push({ start: Number(single[1]), end: Number(single[1]) });
			continue;
		}
		// info 区间：1-50 / 1..50 / 1+49（+N 计长）
		const range = /^(\d+)(?:-|\.\.)(\d+)?$/.exec(piece);
		const plus = /^(\d+)\+(\d+)$/.exec(piece);
		if (range) {
			const start = Number(range[1]);
			ranges.push({ start, end: range[2] ? Number(range[2]) : start });
			continue;
		}
		if (plus) {
			ranges.push({ start: Number(plus[1]), end: Number(plus[1]) + Number(plus[2]) });
			continue;
		}
		return null;
	}
	return ranges;
}

/**
 * 应用读选择器（omp read 选择器语义的精简完整版：raw 原样 / 行范围切片）。
 * 选择器为 undefined → 全文；不可解析 → 抛错（与 omp 的 selector 解析错误同语义）。
 * @param content 全文
 * @param sel 选择器（`:raw:1-50` 形态的冒号连接串）
 * @returns 切片内容
 */
function applyReadSelector(content: string, sel: string | undefined): string {
	if (!sel) return content;
	const chunks = sel.split(':');
	const isRaw = chunks[0]?.toLowerCase() === 'raw';
	const rangeChunk = isRaw ? chunks.slice(1).join(':') : sel;
	// info 仅 raw：原样全文
	if (isRaw && rangeChunk === '') return content;
	const lines = content.split('\n');
	const totalLines = lines.length;
	const ranges = parseRangeChunk(rangeChunk, totalLines);
	if (!ranges) {
		throw new Error(`Invalid read selector: :${sel}`);
	}
	const picked: string[] = [];
	for (const range of ranges) {
		const start = Math.max(1, range.start);
		const end = Math.min(totalLines, range.end);
		for (let line = start; line <= end; line += 1) {
			picked.push(lines[line - 1] ?? '');
		}
	}
	return picked.join('\n');
}

/** 读分流选项（审批回调注入缝） */
export interface IdeUrlReadDispatchOptions {
	/** 会话上下文（装配侧编译产出） */
	context?: ResolveContext;
}

/** 写分流选项（审批回调注入缝） */
export interface IdeUrlWriteDispatchOptions {
	/** 是否激活（ide 模式 + xdev 开关）；false 恒走原管道 */
	enabled: boolean;
	/** 会话上下文 */
	context?: ResolveContext;
	/** 写上下文（signal + toolCall，xdevApproved 打标载体） */
	writeContext?: WriteContext;
	/** plan/ask 只读模式（workspace 类别拒写；sandbox/coordination/reply 与 cancels 目标放行） */
	readonlyMode?: boolean;
	/**
	 * 审批回调：writeTier 决策 → 放行判定。
	 * @param tier 审批档位决策
	 * @param policyKey 规则匹配键（xd://<device> 或 scheme）
	 * @param url 目标 URL 串
	 * @returns 放行 true / 拒绝 false
	 */
	requestApproval?: (decision: { tier: UrlToolTier; reason?: string }, policyKey: string, url: string) => Promise<boolean>;
	/** 详情回填袋（reply 档写的回复正文与 useless 标记；生产路径另经线程注入缝投递转录） */
	details?: IdeUrlWriteDetails;
}

/** 读截断提示尾标记（写回截断读投影的检测锚；`assertNotShorterReadProjection` 语义） */
const READ_TRUNCATION_MARKERS = ['[... TRUNCATED', '... (truncated)', '[truncated]', 'ARTIFACT TRUNCATED'];

/** hashline 快照头（read 输出首行 `[path#hash]`；写回时剥离，防展示前缀混入内容） */
const HASHLINE_HEADER_RE = /^\s*\[[^\][\n#]+#[^\][\n]+\]\s*\r?\n/;

/**
 * 剥离写内容中的 read 展示前缀（hashline 快照头）。
 * 模型常把 read 输出原样复制进 write content；快照头是展示产物而非内容本体。
 * （行号前缀剥离未启用：read 输出行号格式并非稳定契约，误剥风险高于收益。）
 * @param content 原始写内容
 * @returns 剥离后内容
 */
function stripWriteDisplayPrefix(content: string): string {
	return content.replace(HASHLINE_HEADER_RE, '');
}

/**
 * 写回内容是否为「更短的读投影」（截断读输出被当作新内容回写会丢数据）。
 * 命中截断标记且内容长度明显偏短时拒绝。
 * @param content 待写内容
 * @param existing 现有内容（存在时对比长度）
 * @returns 拒绝原因文本；通过 null
 */
function detectShorterReadProjection(content: string, existing: string | null): string | null {
	const hitMarker = READ_TRUNCATION_MARKERS.some((marker) => content.includes(marker));
	if (hitMarker) {
		return '内容末尾带读截断标记：疑似把截断读输出当作完整内容回写。请先完整读取目标后重写。';
	}
	if (existing !== null && existing.length > 0 && content.length > 0 && content.length < existing.length * 0.5) {
		return `内容长度仅为现有内容的 ${Math.round((content.length / existing.length) * 100)}%：疑似写入截断投影。如确需截短请明确说明。`;
	}
	return null;
}

/**
 * scheme 名形近纠错（误拼 `local/xxx`、`artfac://x` 等给出候选提示）。
 * @param input 原始输入
 * @param knownSchemes 已注册 scheme 列表
 * @returns 纠错提示行；无疑似时空串
 */
function typoSchemeHint(input: string, knownSchemes: readonly string[]): string {
	const schemeLike = /^([a-z][a-z0-9+.-]*)[/:]/i.exec(input)?.[1]?.toLowerCase();
	if (!schemeLike || knownSchemes.includes(schemeLike)) return '';
	// info 分隔符缺失形态：`xd/memory_search`（单斜杠）
	const near = knownSchemes.filter(
		(candidate) => candidate.startsWith(schemeLike) || schemeLike.startsWith(candidate) || candidate.includes(schemeLike),
	);
	if (near.length === 0) return '';
	return `\n提示：${schemeLike} 不是已注册 scheme。是否想用 ${near.slice(0, 3).map((name) => `${name}://`).join(' / ')}？`;
}

/** via=file 写落盘标记前缀（调用方据此拿路径走文件管道写入） */
export const IDE_URL_FILE_WRITE_PREFIX = '__IDE_URL_FILE_WRITE__';

/**
 * 解析 via=file 写标记为落盘路径。
 * @param result 写分流结果
 * @returns 落盘路径；非 file 写标记 null
 */
export function parseIdeUrlFileWriteTarget(result: string): string | null {
	return result.startsWith(IDE_URL_FILE_WRITE_PREFIX)
		? result.slice(IDE_URL_FILE_WRITE_PREFIX.length)
		: null;
}

/** 判定输入是否为路由可处理的目标（URL 识别守卫；零开销路径） */
export function isIdeUrlTarget(path: string): boolean {
	// info 快速通道：无 scheme 形态直接排除（绝大多数文件路径）
	const match = /^[a-z][a-z0-9+.-]*:\/\//i.exec(path);
	return match !== null;
}

/**
 * read 分流执行：URL → 路由目标（file-backed 走文件管道 + 选择器；resource 走 resolve）。
 * 非 URL、未注册 scheme 返回 null（调用方走原文件管道）；读分流不设开关门。
 * @param rawPath 模型传入路径（可含读选择器）
 * @param options 分流选项
 * @returns 资源文本；非 URL/未注册时 null
 */
export async function executeInternalUrlRead(rawPath: string, options: IdeUrlReadDispatchOptions): Promise<string | null> {
	if (!isIdeUrlTarget(rawPath)) return null;
	const router = IdeUrlRouter.instance();
	if (!router.canResolve(rawPath)) return null;
	// info skill:// 读结果加 provenance 前缀行（来源可溯，防提示注入归属混淆；file-backed/resource 两分支共用）
	const skillPrefix =
		parseInternalUrl(router.split(rawPath).path).protocol.replace(/:$/, '').toLowerCase() === 'skill'
			? `[read from ${rawPath}]\n\n`
			: '';
	try {
		// info 路由目标：file-backed scheme 命中 locate 走文件读取管道；其余走 resolve
		const target = await router.target(rawPath, options.context);
		if (target?.kind === 'file') {
			const ext = path.extname(target.path).toLowerCase();
			// info 图片目标：read 为文本通道，引导用 view_image 工具查看（图片渲染走独立通道）
			if (IMAGE_EXTS.has(ext)) {
				const size = (await fs.stat(target.path)).size;
				return `[image resource at ${target.path} (${size} bytes)；用 view_image 工具查看该路径以获取图像内容]`;
			}
			const raw = await fs.readFile(target.path, 'utf8');
			// info 读选择器：raw/行范围切片（选择器解析错误原样报出）
			return skillPrefix + applyReadSelector(raw, target.sel);
		}
		// info resource：解析内容；file-backed 未命中 locate 时回落 resolve
		const bare = router.split(rawPath).path;
		const resource = await router.resolve(bare, options.context);
		// info shape==='value'：离散提取值原样返回（无行选择器、无分页）
		if (resource.shape === 'value') return `${skillPrefix}${resource.content}`;
		// info resource 内容按选择器切片（文档型资源的行范围）
		return `${skillPrefix}${applyReadSelector(resource.content, target?.sel)}`;
	} catch (error) {
		// info 路由解析错误以 error: 前缀文本返回（模型可读自修复）+ 结构化失败日志
		const message = error instanceof Error ? error.message : String(error);
		logUrlDispatchFailure({ rawPath, operation: 'read', error: message });
		return `error: ${message}`;
	}
}

/**
 * 从审批键提取 xd 设备名（内层审批键用）。
 * @param policyKey 外层门使用的审批键
 * @returns 规范设备名；非 xd 键返回 undefined
 */
function xdevDeviceKeyOf(policyKey: string): string | undefined {
	const trimmed = policyKey.trim();
	if (!trimmed.toLowerCase().startsWith(XD_URL_PREFIX)) return undefined;
	const name = trimmed.slice(XD_URL_PREFIX.length);
	return name.length > 0 ? name : undefined;
}

/**
 * write 路径执行：URL → 处理链 → handler/file 写入（URL 未被处理返回 null）。
 * 返回结构化内容块（文本 + 图片），由调用方透传给模型。
 * @param rawPath 模型传入路径
 * @param content 写入内容
 * @param options 调用选项
 * @returns 结构化内容块；非 URL/未处理返回 null
 */
export async function executeInternalUrlWriteContent(
	rawPath: string,
	content: string,
	options: IdeUrlWriteDispatchOptions,
): Promise<InternalWriteResult | null> {
	if (!options.enabled || !isIdeUrlTarget(rawPath)) return null;
	const router = IdeUrlRouter.instance();
	const normalized = router.normalize(rawPath);
	const writeTarget = router.writeTarget(normalized);
	if (!writeTarget) {
		// info URI 形近纠错（误拼 scheme / 缺分隔符）
		const hint = typoSchemeHint(normalized, [...router.specs().keys()]);
		return hint ? writeErrorResult(`无法写入 ${normalized}。${hint}`) : null;
	}
	try {
		// info 写工具面向整文件：剥整文件选择器，其余选择器报错
		const bare = router.peelWriteSelector(normalized, 'write');
		// info 读投影防回退：截断读输出被回写会丢数据（先读现有内容比对）
		const existing =
			writeTarget.spec.write?.via === 'file'
				? await router
						.locate(bare, options.context)
						.then((located) => (located ? fs.readFile(located, 'utf8').catch(() => null) : null))
						.catch(() => null)
				: null;
		const projectionIssue = detectShorterReadProjection(content, existing);
		if (projectionIssue) {
			return writeErrorResult(projectionIssue);
		}
		// info 写门：按 spec.write.tier 决策审批（policyKey 指向具体设备）
		const decision = router.writeTier(bare, content, options.writeContext?.session);
		const tier = typeof decision === 'string' ? decision : decision.tier;
		const reason = typeof decision === 'string' ? undefined : decision.reason;
		const policyKey =
			typeof decision === 'string' ? bare.split('://')[0] : decision.policyKey ?? bare.split('://')[0];
		// info 只读拒绝（无 spec.write 的 scheme 在门禁即拒，不弹审批）
		if (reason && typeof decision !== 'string' && decision.policy === 'deny') {
			logUrlDispatchFailure({ rawPath: bare, operation: 'write', error: reason });
			return writeErrorResult(reason);
		}
		// info 设备目标判定（只读收窄与审批归属共用）：xd:// 名称 + 是否挂载
		const xdTarget = writeTarget.spec.write?.scope === 'device' ? parseXdUrl(bare) : null;
		const mountedNames = options.writeContext?.session?.xdevState?.mountedNames;
		const deviceMounted =
			xdTarget?.name != null && mountedNames instanceof Set && mountedNames.has(xdTarget.name);
		// info plan/ask/debug 只读模式：workspace 类别拒写（sandbox/coordination/reply 放行；
		// info device 档收窄到挂载集——xd:// 派发仅挂载设备可达，顶层激活的副作用工具
		// info（写/命令族）不在挂载名单内，防止经设备面绕过只读剥离约束；
		// info 挂载设备的写/exec 档仍按设备档位逐调用送审，read 档免审）；
		// info cancels 目标（proc://<id>/kill 等）仅取消后台工作不改工作区，与 coordination 同门放行
		if (options.readonlyMode) {
			const spec = writeTarget.spec;
			const scope = spec.write?.scope;
			const cancelsWrite = spec.write?.cancels?.(writeTarget.url) === true;
			if (scope === 'device') {
				// info 只读会话 device 档一律要求 xd:// 且已挂载：未知设备承载 scheme 无档位治理，
				// info 按失败关闭拒绝（防未来新增 handler 在只读模式静默开口）
				if (xdTarget === null || !deviceMounted) {
					return writeErrorResult(
						`当前会话为只读模式：仅挂载设备可经设备面派发（${bare} 已拒绝）。local:// scratch 仍可用；工作区写入被拒绝。`,
					);
				}
			} else if (scope && !PLAN_ALLOWED_SCOPES.has(scope) && !cancelsWrite) {
				return writeErrorResult(
					`当前会话为只读模式（${bare} 属 workspace 变更）。local:// scratch 仍可用；工作区写入被拒绝。`,
				);
			}
		}
		// info 审批归属：挂载设备与非 xd scheme 由外层 URL 门审批；
		// info 顶层激活工具（未挂载）保留自身 execute 内审批门（直调同口径），外层不重复弹卡
		const outerApprovalOwned = options.readonlyMode || xdTarget === null || deviceMounted;
		// info 审批回调（tier=read 恒放行；上层未注入回调时 write/exec 请求视为未批准）
		if (tier !== 'read' && outerApprovalOwned) {
			const approved = options.requestApproval
				? await options.requestApproval({ tier, reason }, policyKey, bare)
				: false;
			if (!approved) {
				// info 拒绝文案按是否具备审批通道区分（无通道 = fail-closed，不是用户否决）
				const denial = options.requestApproval
					? '用户未批准此次写入'
					: '当前会话未注入审批通道，执行/写入类目标按失败关闭拒绝';
				logUrlDispatchFailure({ rawPath: bare, operation: 'write', error: reason ?? denial });
				return writeErrorResult(`${denial}（${bare}）。`);
			}
		}
		// info 仅外层门真正承担审批的目标才打标：未挂载的顶层激活设备由内层自行审批
		if (outerApprovalOwned && options.writeContext?.toolCall?.context) {
			const ctx: UrlToolContext = { ...options.writeContext.toolCall.context, xdevApproved: true };
			// info 打标同时写入审批键（规范设备名），内层仅在键与自身一致时短路，防止跨目标复用
			const deviceKey = xdevDeviceKeyOf(policyKey);
			if (deviceKey) {
				ctx.xdevPolicyKey = deviceKey;
			}
			options.writeContext.toolCall.context = ctx;
		}
		// info via=file scheme（local://）：写由调用方对 locate({create:true}) 路径走文件管道，
		// 不进 router.write；返回结构化标记把落盘路径交给调用方
		if (writeTarget.spec.write?.via === 'file') {
			const located = await router.locate(bare, options.context, { create: true });
			if (!located) return writeErrorResult(`无法定位写入目标（${bare}）。`);
			return { content: [{ type: 'text', text: `${IDE_URL_FILE_WRITE_PREFIX}${located}` }] };
		}
		// info handler 写：`payload: 'verbatim'`（消息/stdin/per-id 指令）原样传递；
		// info 其余剥离 read 展示前缀（hashline 快照头）后派发
		const isVerbatim = writeTarget.spec.write?.payload === 'verbatim';
		const cleaned = isVerbatim ? content : stripWriteDisplayPrefix(content);
		const result = await router.write(bare, cleaned, options.writeContext);
		// info handler 无产物：执行通道未产出模型可见结果
		if (!result) return null;
		// info handler 无价值标记回填详情（工具卡不展示；渲染抑制由渲染层消费）
		if (options.details && result.useless === true) options.details.useless = true;
		// info reply 档写（out:// 等）：回复正文不走工具卡，回填详情并经线程注入缝转为 assistant 文本
		if (writeTarget.spec.write?.scope === 'reply' && result.isError !== true) {
			if (options.details) options.details.reply = content;
			deliverOutReply(options.writeContext?.session?.threadId ?? options.context?.sessionId, content);
		}
		return result;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		logUrlDispatchFailure({ rawPath, operation: 'write', error: message });
		return writeErrorResult(message);
	}
}

/**
 * write 分流执行（文本视图）：仅返回文本结果，保持既有调用方契约。
 * @param rawPath 模型传入路径
 * @param content 写入内容
 * @param options 分流选项
 * @returns 结果文本；非 URL/未激活 null
 */
export async function executeInternalUrlWrite(
	rawPath: string,
	content: string,
	options: IdeUrlWriteDispatchOptions,
): Promise<string | null> {
	const result = await executeInternalUrlWriteContent(rawPath, content, options);
	if (!result) return null;
	const text = result.content
		.map((block) => (block.type === 'text' ? block.text : ''))
		.filter(Boolean)
		.join('\n');
	return result.isError ? `error: ${text}` : text;
}

/**
 * 构造错误结果内容块（错误前缀由文本视图包装器统一补）。
 * @param message 不含 error: 前缀的错误说明
 */
function writeErrorResult(message: string): InternalWriteResult {
	return { content: [{ type: 'text', text: message }], isError: true };
}

/** edit URL 目标解析结果：拒绝文案 / 落盘路径 / 非 URL 目标（都为 null → 走原管道） */
export interface IdeUrlEditResolution {
	/** 模型可读拒绝文案（fileWritable 门外/选择器非法等）；走原管道时 null */
	error: string | null;
	/** 落盘真实路径（参数重写用）；走原管道时 null */
	path: string | null;
}

/** edit URL 目标解析选项（会话身份最小面） */
export interface IdeUrlEditResolveOptions {
	/** 工作区根（cwd） */
	cwd?: string;
	/** 线程 id */
	sessionId?: string;
	/** 装配技能清单 */
	skills?: readonly UrlSkillMeta[];
	/** 装配规则清单 */
	rules?: readonly UrlRuleMeta[];
	/** 会话绑定（local:// 等 scratch scheme 需要；IdeUrlSessionShape 兼容面透传） */
	session?: ResolveContext['session'];
	/** local:// 会话根选项（scratch 根解析） */
	localProtocolOptions?: ResolveContext['localProtocolOptions'];
	/** 远端搜索查询（提供时优先单条远端命令，避免逐目录枚举） */
	searchQuery?: UrlRemoteSearchQuery;
}

/**
 * edit 的内部 URL 目标解析（fileWritable 门语义）：
 * - 非 URL 目标（都为 null）：返回 {null, null}，调用方走原 edit 管道；
 * - 行/部分选择器拒绝（edit 面向整文件，仅整文件展示选择器放行）；
 * - 仅 spec.write.via==='file' 且非 immutable 的 file-backed scheme 可编辑
 *   （handler 写 scheme 报「经 write 修改」，只读 scheme 报「只读」）；
 * - 通过后 locate({create:true}) 落盘路径（含写目标 containment 校验）。
 * @param rawPath 模型传入路径（可含选择器）
 * @param options 会话身份选项
 * @returns 解析结果
 */
export async function resolveInternalUrlEditTarget(
	rawPath: string,
	options?: IdeUrlEditResolveOptions,
): Promise<IdeUrlEditResolution> {
	if (!isIdeUrlTarget(rawPath)) return { error: null, path: null };
	const router = IdeUrlRouter.instance();
	const normalized = router.normalize(rawPath);
	try {
		// info 写工具面向整文件：剥整文件展示选择器，其余选择器报错
		const bare = router.peelWriteSelector(normalized, 'edit');
		const writeTarget = router.writeTarget(bare);
		if (!writeTarget) {
			// info URI 形近纠错（误拼 scheme / 缺分隔符）
			const hint = typoSchemeHint(bare, [...router.specs().keys()]);
			return { error: `error: 无法编辑 ${bare}。${hint}`, path: null };
		}
		const spec = writeTarget.spec;
		if (spec.write?.via !== 'file' || spec.immutable) {
			const reason =
				spec.write?.via === 'handler' ? '由 write 工具经处理器写入，不可 edit' : '为只读资源';
			return { error: `error: ${bare} ${reason}`, path: null };
		}
		const located = await router.locate(bare, buildResolveContext(options), { create: true });
		if (!located) {
			return { error: `error: 无法定位 ${bare} 的本地文件目标`, path: null };
		}
		return { error: null, path: located };
	} catch (error) {
		return { error: `error: ${error instanceof Error ? error.message : String(error)}`, path: null };
	}
}

/** 由会话身份最小面构建 ResolveContext（edit 解析专用） */
function buildResolveContext(options?: IdeUrlEditResolveOptions): ResolveContext {
	return {
		cwd: options?.cwd,
		sessionId: options?.sessionId,
		...(options?.skills ? { skills: options.skills } : {}),
		...(options?.rules ? { rules: options.rules } : {}),
		...(options?.session ? { session: options.session } : {}),
		...(options?.localProtocolOptions ? { localProtocolOptions: options.localProtocolOptions } : {}),
	} as ResolveContext;
}

/**
 * 远端搜索结果渲染（grep 按文件分组；glob 仅路径并复用调用方通配匹配）。
 * @param scope 作用域 URL
 * @param query 搜索查询
 * @param result 远端结果
 * @param matcher 通配匹配器（glob 用）
 * @returns 模型可读结果文本
 */
function formatRemoteSearchResult(
	scope: string,
	query: UrlRemoteSearchQuery,
	result: UrlRemoteSearchResult,
	matcher: (url: string, content: string) => boolean,
): string {
	if (query.kind === 'glob') {
		const hits = result.hits.filter((hit) => matcher(hit.url, hit.content));
		if (hits.length === 0) {
			return `No files matched in ${scope} (${result.scanned} remote entries scanned${result.truncated ? ', truncated' : ''}).`;
		}
		return `${hits.map((hit) => hit.url).join('\n')}\n\n[glob: ${hits.length} files${result.truncated ? ', truncated' : ''}]`;
	}
	if (result.hits.length === 0) {
		return `No matches in ${scope} (searched remotely${result.truncated ? ', truncated' : ''}).`;
	}
	const body = result.hits.map((hit) => `${hit.url}\n${hit.content}`).join('\n\n');
	const notice = result.truncated ? '\n\n[truncated: remote search hit its output limit]' : '';
	return `${body}${notice}`;
}

/**
 * URL 作用域枚举搜索（enumerate 展开 + 匹配）：
 * 识别 path 参数中的 URL 作用域（如 ide://、skill://alpha），经 handler.enumerate
 * 展开叶子文档清单，对内容执行正则/通配匹配，返回模型可读结果。
 * 无 URL 作用域（全本地路径）返回 null（调用方走原 rg/glob 管道）。
 * @param scopePath path 参数原串（可 `;` 分隔多目标；仅当存在 URL 目标时接管）
 * @param matcher 匹配器（grep: 内容正则；glob: 路径通配）
 * @param options 会话身份选项
 * @returns 命中清单文本；无 URL 目标/不可枚举时 null
 */
export async function searchInternalUrlScope(
	scopePath: string,
	matcher: (url: string, content: string) => boolean,
	options?: IdeUrlEditResolveOptions,
): Promise<string | null> {
	if (!isIdeUrlTarget(scopePath)) return null;
	const router = IdeUrlRouter.instance();
	const normalized = router.normalize(scopePath.trim());
	if (!router.canResolve(normalized)) return null;
	try {
		const context = buildResolveContext(options);
		// info 远端 scheme 优先单条远端命令检索（一次 RTT，避免逐目录枚举）
		if (options?.searchQuery) {
			const remote = await router.searchRemote(normalized, options.searchQuery, context);
			if (remote !== null) {
				return formatRemoteSearchResult(normalized, options.searchQuery, remote, matcher);
			}
		}
		const docs = await router.enumerate(normalized, context);
		// info scheme 不可枚举：null 交回原管道（原管道给出自己的诊断）
		if (docs === null) return null;
		const hits = docs.filter((doc) => matcher(doc.url, doc.content));
		if (hits.length === 0) {
			return `No matches in ${normalized} (${docs.length} documents searched).`;
		}
		return hits.map((doc) => `${doc.url}\n${doc.content}`).join('\n\n');
	} catch (error) {
		// info URL 失败携带 handler 诊断（模型可读自修复）
		return `error: Cannot search ${normalized}: ${error instanceof Error ? error.message : String(error)}`;
	}
}
