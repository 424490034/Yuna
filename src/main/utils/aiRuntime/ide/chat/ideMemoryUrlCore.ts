/**
 * memory:// 协议 handler：记忆文件根读取 + 多后端记忆 id 寻址。
 *
 * URL 形态：
 * - memory://root：默认记忆摘要文件
 * - memory://root/<path>：记忆根内相对路径
 * - memory://<memory-id>：mnemopi 完整记忆行（YAML 元数据头 + 正文）
 *
 * 会话身份绑定三层（调用方自己的记忆后端与记忆根才是答案）：
 * 1. sessionFile / sessionId 精确身份 → 绑定唯一活跃会话条目
 * 2. cwd 唯一命中注册表条目 → 绑定该条目（同 cwd 多会话不绑定，防互相冒名）
 * 3. 无任何身份 → legacy：全注册表扫描回退
 * 注册表经 setMemorySessionRegistry 注入（装配侧接线缝）；缺省空表。
 * 记忆根 = <cwd>/.yuna/memory（本地文件后端）。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import {
	buildDirectoryResource,
	containedRealPath,
	contentTypeForPath,
	ensureCreatableWithinRoot,
	validateRelativePath,
} from './ideUrlFsResourceCore';
import type {
	InternalResource,
	InternalUrl,
	LocateOptions,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
	UrlCompletion,
} from './ideUrlRouterTypes';
import { MEMORY_PROMPT_DOC } from './ideUrlPromptDocs';

/** 默认记忆摘要文件（裸 memory://root 指向） */
const DEFAULT_MEMORY_FILE = 'memory_summary.md';

/** 唯一文件记忆命名空间 */
const MEMORY_NAMESPACE = 'root';

/** hindsight 后端的纠正指引（检索结果即最终结果，防误寻址跑偏） */
const HINDSIGHT_GUIDANCE =
	'hindsight 记忆不可经 memory:// 寻址：检索结果即最终结果，请用 recall 检索、reflect 综合。' +
	'memory://<memory-id> 读取仅在 memory.backend=mnemopi 下可用。';

/**
 * 会话注册表条目（活跃会话快照的最小身份面）。
 * 装配侧从会话管理器投影；backendId 缺省时回退提供方全局后端事实。
 */
export interface MemorySessionEntry {
	/** 会话文件路径（精确身份） */
	sessionFile?: string;
	/** 稳定线程 id（精确身份） */
	sessionId?: string;
	/** 会话工作区根（记忆根推导与 cwd 唯一性判定） */
	cwd?: string;
	/** 该会话的记忆后端 id（压过提供方全局值） */
	backendId?: string;
}

/** 会话注册表缝（装配侧注入；缺省空表 = 无绑定，精确身份失配即 off） */
export interface MemorySessionRegistry {
	/** 列出全部活跃会话条目 */
	list(): readonly MemorySessionEntry[];
}

/** 进程级注册表（装配侧注入） */
let sessionRegistry: MemorySessionRegistry | undefined;

/**
 * 注入会话注册表（装配侧接线：会话快照 → 身份绑定数据源）。
 * @param registry 注册表实现；undefined 解除注入
 */
export function setMemorySessionRegistry(registry: MemorySessionRegistry | undefined): void {
	sessionRegistry = registry;
}

/** mnemopi 记忆行命中（行 + 所属 bank/store，渲染 YAML 元数据头用；bank/store 可选——纯正文串适配器不携带） */
export interface MnemopiMemoryHit {
	/** bank 名 */
	bank?: string;
	/** 存储标识 */
	store?: string;
	/** 记忆行 */
	row: {
		/** 记忆 id */
		id: string;
		/** 记忆正文 */
		content: string;
		/** 记忆类型（episodic/semantic 等） */
		memory_type?: string;
		/** 来源 */
		source?: string;
		/** 时间戳 */
		timestamp?: string;
		/** 创建时间 */
		created_at?: string;
		/** 重要度 */
		importance?: number;
		/** 真实性评分 */
		veracity?: string;
		/** 会话 id */
		session_id?: string;
		/** 附加元数据 */
		metadata?: unknown;
	};
}

/** 记忆后端寻址提供方缝（装配侧注入；默认 local 文件后端） */
export interface MemoryUrlProvider {
	/** 当前记忆后端 id */
	backendId(): string;
	/**
	 * mnemopi 按 id 作用域查找（命中返回行与 bank/store；未命中 undefined）。
	 * 兼容纯正文串形状（旧适配器）：以最小行渲染（id+正文），结构化
	 * 适配器升级后自动补齐 bank/store/元数据头字段。
	 */
	findById?(cwd: string, id: string): Promise<MnemopiMemoryHit | string | undefined>;
	/** 后端可见的 id 候选（complete 用） */
	listIds?(cwd: string): Promise<string[]>;
}

/** 进程级提供方（装配侧注入） */
let memoryUrlProvider: MemoryUrlProvider | undefined;

/**
 * 注入记忆后端寻址提供方。
 * @param provider 提供方实现
 */
export function setMemoryUrlProvider(provider: MemoryUrlProvider | undefined): void {
	memoryUrlProvider = provider;
}

/** 当前后端 id（未注入时按 local 文件后端） */
function currentBackendId(): string {
	return memoryUrlProvider?.backendId() ?? 'local';
}

/**
 * 记忆调用方绑定：会话身份三层解析的结果。
 * entry = 绑定到的会话条目；backend = 生效后端（条目 > 提供方 > local）；
 * legacy = 无任何身份（保留历史全注册表扫描）；off = 精确身份指向的会话已消失。
 */
interface MemoryCallerBinding {
	/** 绑定的会话条目 */
	entry: MemorySessionEntry | undefined;
	/** 生效记忆后端 id；无法确定 undefined */
	backend: string | undefined;
	/** 无任何身份的历史调用方 */
	legacy: boolean;
	/** 精确身份失配（陈旧调用方；幸存同伴不得代答） */
	off: boolean;
}

/**
 * 按三层规则解析记忆调用方身份。
 * sessionFile/sessionId 是精确身份且优先；cwd 仅在唯一命中时绑定；
 * 精确身份失配即 off（绝不回退到同 cwd 的其他会话）。
 * @param context 调用方上下文
 * @returns 绑定结果
 */
function resolveMemoryCaller(context: ResolveContext | undefined): MemoryCallerBinding {
	const entries = sessionRegistry?.list() ?? [];
	// info 第一层：sessionFile / sessionId 精确身份
	if (context?.sessionFile !== undefined) {
		const byFile = entries.find((entry) => entry.sessionFile === context.sessionFile);
		if (byFile) {
			return { entry: byFile, backend: byFile.backendId ?? currentBackendId(), legacy: false, off: false };
		}
	}
	if (context?.sessionId !== undefined) {
		const byId = entries.find((entry) => entry.sessionId === context.sessionId);
		if (byId) {
			return { entry: byId, backend: byId.backendId ?? currentBackendId(), legacy: false, off: false };
		}
	}
	// info 精确身份失配 = 陈旧调用方：任何同伴（含同 cwd）都不得代答
	if (context?.sessionFile !== undefined || context?.sessionId !== undefined) {
		return { entry: undefined, backend: 'off', legacy: false, off: true };
	}
	// info 第二层：cwd 唯一命中绑定（同 cwd 多会话不绑定，防互相冒名）
	if (context?.cwd !== undefined) {
		const sameCwd = entries.filter((entry) => entry.cwd === context.cwd);
		if (sameCwd.length === 1) {
			const bound = sameCwd[0];
			return {
				entry: bound,
				backend: bound?.backendId ?? currentBackendId(),
				legacy: false,
				off: false,
			};
		}
		// info cwd 未绑定单一身份：文件根仍按 cwd 钉定，但身份未确认
		return { entry: undefined, backend: currentBackendId(), legacy: false, off: false };
	}
	// info 第三层：无任何身份 → legacy 全注册表扫描回退
	return { entry: undefined, backend: currentBackendId(), legacy: true, off: false };
}

/**
 * 记忆根推导：cwd → <cwd>/.yuna/memory（多会话正确性：根钉到调用会话 cwd）。
 * @param cwd 工作区根
 * @returns 记忆根绝对路径
 */
function memoryRootForCwd(cwd: string): string {
	return path.join(path.resolve(cwd), '.yuna', 'memory');
}

/**
 * 调用方可见的记忆根列表：context.cwd 优先，其次绑定条目 cwd（钉根）；
 * legacy 无 cwd 时全注册表扫描（去重，子代理与主会话可不同根）。
 * @param context 调用方上下文
 * @param binding 绑定结果
 * @returns 记忆根列表（可能为空）
 */
function memoryRootsForContext(context: ResolveContext | undefined, binding: MemoryCallerBinding): string[] {
	const cwd = context?.cwd ?? binding.entry?.cwd;
	if (cwd) return [memoryRootForCwd(cwd)];
	const roots: string[] = [];
	for (const entry of sessionRegistry?.list() ?? []) {
		if (!entry.cwd) continue;
		const root = memoryRootForCwd(entry.cwd);
		if (!roots.includes(root)) roots.push(root);
	}
	return roots;
}

/**
 * 文件记忆根不可用的后端感知指引：点名当前后端并导向可真正回答的工具
 * （mnemopi → recall/reflect 与 memory://<id>；hindsight → recall/reflect），
 * 而非对后端已健康的调用方空喊「启用记忆」。
 * @param backend 生效后端 id
 * @returns 错误
 */
function fileBackedRootUnavailableError(backend: string | undefined): Error {
	if (backend === undefined || backend === 'local') {
		return new Error('当前项目尚无记忆产物（memory://root 不可用）。请先在启用记忆的会话中运行一次。');
	}
	const searchHint =
		backend === 'mnemopi'
			? '可用 recall/reflect 检索 mnemopi 记忆，或用 memory://<memory-id> 读取完整记忆行。'
			: backend === 'hindsight'
				? '可用 recall/reflect 检索 hindsight 记忆。'
				: '';
	return new Error(`文件记忆仅在 local 后端存在（当前后端：${backend}）。${searchHint}`);
}

/**
 * 非 root 命名空间在当前后端下不可寻址的指引（列出受支持的命名空间）。
 * @param namespace 收到的命名空间
 * @param backend 生效后端 id
 * @returns 错误
 */
function unknownNamespaceError(namespace: string, backend: string): Error {
	return new Error(
		`memory://<id> 在当前记忆后端（${backend}）下不可寻址。` +
			`支持的命名空间：root（文件记忆摘要）；memory.backend=mnemopi 时支持按记忆 id 读取。收到 namespace: ${namespace}`,
	);
}

/**
 * legacy 视角的 hindsight 激活判定：
 * mnemopi 作用域为空（无任何会话跑在 mnemopi 后端）且注册表内存在 hindsight 会话时，
 * 说明记忆实际由 hindsight 承载 → memory://<id> 不可寻址，应给纠正指引。
 * @returns hindsight 承载记忆时 true
 */
function legacyHindsightActive(): boolean {
	const entries = sessionRegistry?.list() ?? [];
	const hasMnemopiScope = entries.some(
		(entry) => (entry.backendId ?? currentBackendId()) === 'mnemopi',
	);
	if (hasMnemopiScope) return false;
	return entries.some((entry) => entry.backendId === 'hindsight');
}

/**
 * 把 memory:// URL 解析为记忆根下绝对路径（仅 root 命名空间）。
 * @param url 已解析 URL
 * @param memoryRoot 记忆根
 * @returns 目标绝对路径
 */
function resolveMemoryUrlToPath(url: InternalUrl, memoryRoot: string): string {
	const namespace = url.rawHost || url.hostname;
	if (!namespace) {
		throw new Error('memory:// URL requires a namespace: memory://root');
	}
	if (namespace !== MEMORY_NAMESPACE) {
		throw unknownNamespaceError(namespace, currentBackendId());
	}

	const rawPathname = url.rawPathname ?? url.pathname;
	const hasPath = rawPathname && rawPathname !== '/' && rawPathname !== '';
	// info 裸 memory://root → 默认摘要文件
	if (!hasPath) {
		return path.resolve(memoryRoot, DEFAULT_MEMORY_FILE);
	}
	let relativePath: string;
	try {
		relativePath = decodeURIComponent(rawPathname.slice(1));
	} catch {
		throw new Error(`Invalid URL encoding in memory:// path: ${url.href}`);
	}
	validateRelativePath(relativePath, 'memory');
	return path.resolve(memoryRoot, relativePath);
}

/** 裸 memory://root 判定（无路径 → 读默认摘要文件） */
function isBareMemoryUrl(url: InternalUrl): boolean {
	const rawPathname = url.rawPathname ?? url.pathname;
	return !rawPathname || rawPathname === '/';
}

/**
 * 在单个记忆根下定位：根 realpath + 目标三层包裹校验。
 * 根不存在返回 undefined。
 * @param url 已解析 URL
 * @param memoryRoot 记忆根
 * @param directory 裸 URL 是否定位目录形态
 * @returns 根/词法目标/真实目标；根缺失 undefined
 */
async function locateInRoot(
	url: InternalUrl,
	memoryRoot: string,
	directory: boolean,
): Promise<{ root: string; target: string; real: string | undefined } | undefined> {
	let resolvedRoot: string;
	try {
		resolvedRoot = await fs.realpath(path.resolve(memoryRoot));
	} catch (error) {
		if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return undefined;
		throw error;
	}
	const target = directory && isBareMemoryUrl(url) ? resolvedRoot : resolveMemoryUrlToPath(url, resolvedRoot);
	return { root: resolvedRoot, target, real: await containedRealPath(target, resolvedRoot, 'memory', url.href) };
}

/**
 * 在单个记忆根下尝试解析；目标不存在返回 undefined。
 * @param url 已解析 URL
 * @param memoryRoot 记忆根
 * @returns 资源；未命中 undefined
 */
async function tryResolveInRoot(url: InternalUrl, memoryRoot: string): Promise<InternalResource | undefined> {
	const realTargetPath = (await locateInRoot(url, memoryRoot, false))?.real;
	if (realTargetPath === undefined) return undefined;

	const stat = await fs.stat(realTargetPath);
	if (stat.isDirectory()) {
		return buildDirectoryResource(url.href, realTargetPath);
	}
	if (!stat.isFile()) {
		throw new Error(`memory:// URL must resolve to a file or directory: ${url.href}`);
	}

	const content = await fs.readFile(realTargetPath, 'utf8');
	return {
		url: url.href,
		content,
		contentType: contentTypeForPath(realTargetPath),
		size: Buffer.byteLength(content, 'utf-8'),
		sourcePath: realTargetPath,
		notes: [],
	};
}

/**
 * 把提供方原始返回归一为记忆行命中：纯正文串（旧适配器形状）包装为
 * 最小行（id+正文），结构化命中原样透传。
 * @param id 记忆 id
 * @param raw 提供方原始返回
 * @returns 归一命中；undefined 透传
 */
function normalizeMnemopiHit(id: string, raw: MnemopiMemoryHit | string | undefined): MnemopiMemoryHit | undefined {
	if (raw === undefined) return undefined;
	if (typeof raw === 'string') return { row: { id, content: raw } };
	return raw;
}

/**
 * 在绑定作用域内查找 mnemopi 记忆 id：
 * 绑定会话按「调用上下文 cwd → 绑定条目 cwd」直查其项目 bank；
 * 绑定会话未记录文件系统工作区（untitled 等非 folder 工作区）或 legacy 调用方
 * 按注册表工作区逐个直查（首个命中胜出，与文件记忆根扫描同口径），
 * 绝不静默返回「未查询」。
 * @param id 记忆 id
 * @param binding 绑定结果
 * @param context 调用方上下文
 * @returns 命中；全部作用域未命中 undefined
 */
async function findMnemopiHit(
	id: string,
	binding: MemoryCallerBinding,
	context: ResolveContext | undefined,
): Promise<MnemopiMemoryHit | undefined> {
	const findById = memoryUrlProvider?.findById;
	if (!findById) return undefined;
	// info 绑定会话：定位到工作区即直查该会话的 bank（单点查询）
	if (!binding.legacy) {
		const cwd = context?.cwd ?? binding.entry?.cwd;
		if (cwd) return normalizeMnemopiHit(id, await findById(cwd, id));
	}
	// info 无可用工作区（绑定会话未记录 cwd 或 legacy）：按注册表 cwd 扫描回退（去重）
	const seen = new Set<string>();
	for (const entry of sessionRegistry?.list() ?? []) {
		if (!entry.cwd || seen.has(entry.cwd)) continue;
		seen.add(entry.cwd);
		const hit = normalizeMnemopiHit(id, await findById(entry.cwd, id));
		if (hit) return hit;
	}
	return undefined;
}

// info 绑定会话是否定位到工作区（单点直查；false = 走注册表扫描口径）
function bankLookupScoped(binding: MemoryCallerBinding, context: ResolveContext | undefined): boolean {
	return (context?.cwd ?? binding.entry?.cwd) !== undefined;
}

/**
 * 把 mnemopi 记忆行渲染为 markdown 文档：YAML 元数据头（bank/store/类型/
 * 时间戳/重要度/会话 id/附加元数据）+ 正文——代理无需从 recall 预览反推
 * 工作记忆与情景记忆的归属与属性。
 * @param url 已解析 URL
 * @param hit 命中的记忆行
 * @returns 文档资源
 */
function renderMnemopiMemory(url: InternalUrl, hit: MnemopiMemoryHit): InternalResource {
	const { row, bank, store } = hit;
	const meta = row.metadata == null ? '' : `metadata: ${JSON.stringify(row.metadata)}\n`;
	const header =
		'---\n' +
		`id: ${row.id}\n` +
		// info bank/store 仅结构化适配器携带（纯正文串旧形状省略对应行）
		(bank ? `bank: ${bank}\n` : '') +
		(store ? `store: ${store}\n` : '') +
		(row.memory_type ? `memory_type: ${row.memory_type}\n` : '') +
		(row.source ? `source: ${row.source}\n` : '') +
		(row.timestamp ? `timestamp: ${row.timestamp}\n` : '') +
		(row.created_at ? `created_at: ${row.created_at}\n` : '') +
		(row.importance != null ? `importance: ${row.importance}\n` : '') +
		(row.veracity ? `veracity: ${row.veracity}\n` : '') +
		(row.session_id ? `session_id: ${row.session_id}\n` : '') +
		meta +
		'---\n\n';
	const content = `${header}${row.content}`;
	return {
		url: url.href,
		content,
		contentType: 'text/markdown',
		size: Buffer.byteLength(content, 'utf-8'),
		notes: [],
	};
}

/**
 * memory:// 协议 handler。
 * 调用方会话身份决定后端与记忆根；无身份调用方保留全注册表扫描。
 */
export class IdeMemoryUrlHandler implements ProtocolHandler {
	readonly scheme = 'memory';
	readonly spec: SchemeSpec = {
		backing: 'file',
		selectors: 'lines',
		immutable: true,
		linkable: true,
	};

	/** 文档面：按真实记忆后端门控（仅 local 后端拥有文件记忆读法） */
	promptDoc(): string | undefined {
		// info 装配侧 SchemeHost.memoryBackend 目前恒填 local（buildSchemeHost 硬编码），
		// info 故以注入提供方的后端事实为准门控；装配侧改传真实后端后可切换 host 门禁
		return currentBackendId() === 'local' ? MEMORY_PROMPT_DOC : undefined;
	}

	/**
	 * 解析记忆资源：非 root 命名空间按 mnemopi 记忆 id 分派；
	 * root 命名空间按后端门禁与记忆根存在性区分诊断。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const binding = resolveMemoryCaller(context);
		if (binding.off) {
			throw new Error('Unknown protocol: memory://');
		}
		const namespace = url.rawHost || url.hostname;
		if (!namespace) {
			throw new Error('memory:// URL requires a namespace: memory://root or memory://<memory-id>');
		}

		// info 非 root 命名空间 → mnemopi 记忆 id 查找（read 侧对应 memory_edit 写侧，
		// info 让代理在覆写前检视 recall 预览的完整内容）
		if (namespace !== MEMORY_NAMESPACE) {
			const backend = binding.backend ?? 'local';
			if (backend === 'hindsight') throw new Error(HINDSIGHT_GUIDANCE);
			// info legacy 调用方：mnemopi 作用域为空 + 注册表存在 hindsight 会话 →
			// info 记忆由 hindsight 承载，按其纠正指引回绝（防误寻址跑偏）
			if (binding.legacy && legacyHindsightActive()) throw new Error(HINDSIGHT_GUIDANCE);
			if (backend === 'mnemopi') {
				const hit = await findMnemopiHit(namespace, binding, context);
				if (hit) return renderMnemopiMemory(url, hit);
				throw new Error(
					// info 单点直查（绑定会话定位到工作区）与扫描口径区分诊断
					!binding.legacy && bankLookupScoped(binding, context)
						? `mnemopi 记忆 ${namespace} 未在调用方会话的 bank 中命中。请用 recall 列出可用 id。`
						: `mnemopi 记忆 ${namespace} 未在任何作用域 bank 中命中。请用 recall 列出可用 id。`,
				);
			}
			throw unknownNamespaceError(namespace, backend);
		}

		// info root 门禁：非 local 后端不看文件系统（防早期 local 会话遗留文件跨后端泄漏）
		if (binding.backend !== undefined && binding.backend !== 'local') {
			throw fileBackedRootUnavailableError(binding.backend);
		}

		const roots = memoryRootsForContext(context, binding);
		if (roots.length === 0) {
			throw new Error('memory:// 需要调用方工作区上下文（cwd）以定位记忆根。');
		}

		let anyExists = false;
		for (const root of roots) {
			try {
				await fs.stat(root);
				anyExists = true;
			} catch (error) {
				if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') continue;
				throw error;
			}
			const result = await tryResolveInRoot(url, root);
			if (result) return result;
		}

		// info 根全部缺失 = 项目尚无记忆产物（与「根在文件缺失」区分诊断）
		if (!anyExists) {
			throw fileBackedRootUnavailableError(binding.backend);
		}

		throw new Error(`Memory file not found: ${url.href}（记忆根：${roots.join(', ')}）`);
	}

	/**
	 * 定位记忆文件/目录；options.directory 把裸 memory://root 映射到记忆根目录，
	 * options.create 走可创建校验后返回目标路径（绝不创建任何东西）。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @param options 定位选项
	 * @returns 本地路径；未命中 null
	 */
	async locate(url: InternalUrl, context?: ResolveContext, options?: LocateOptions): Promise<string | null> {
		const binding = resolveMemoryCaller(context);
		if (binding.off) return null;
		const namespace = url.rawHost || url.hostname;
		if (!namespace) {
			throw new Error('memory:// URL requires a namespace: memory://root or memory://<memory-id>');
		}
		// info 非 root 命名空间 / 非 local 后端：无本地承载文件
		if (namespace !== MEMORY_NAMESPACE) return null;
		if (binding.backend !== undefined && binding.backend !== 'local') return null;

		const directory = options?.directory === true;
		let wouldBe: { root: string; target: string } | undefined;
		for (const root of memoryRootsForContext(context, binding)) {
			const located = await locateInRoot(url, root, directory);
			if (located?.real !== undefined) return located.real;
			wouldBe ??= located ?? {
				root: path.resolve(root),
				target:
					directory && isBareMemoryUrl(url)
						? path.resolve(root)
						: resolveMemoryUrlToPath(url, path.resolve(root)),
			};
		}
		if (!options?.create || !wouldBe) return null;
		// info 可创建校验：途中最深现存条目必须规范落在根内，悬空 symlink 穿透写拒绝
		await ensureCreatableWithinRoot(wouldBe.target, wouldBe.root, 'memory', url.href);
		return wouldBe.target;
	}

	/**
	 * 记忆路径同步定位（渲染层 linkable 用）：裸 URL 定位根下摘要文件，
	 * 带路径则定位具体文件；无法解析返回 undefined（绝不抛错）。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 路径；无法解析 undefined
	 */
	locateSync(url: InternalUrl, context?: ResolveContext): string | undefined {
		const binding = resolveMemoryCaller(context);
		if (binding.off) return undefined;
		let memoryRoot: string | undefined;
		try {
			const cwd = context?.cwd ?? binding.entry?.cwd;
			if (!cwd) return undefined;
			memoryRoot = memoryRootForCwd(cwd);
		} catch {
			return undefined;
		}
		try {
			// info 裸 memory://root → 默认摘要文件；带路径 → 根下解析（纯词法定位）
			return resolveMemoryUrlToPath(url, memoryRoot);
		} catch {
			return undefined;
		}
	}

	/**
	 * 补全候选：local 后端给 root 命名空间与记忆根下顶层文件名；
	 * mnemopi 后端给 <memory-id> 占位与实际 id 候选。
	 * @param _query 未用查询
	 * @param context 调用方上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<UrlCompletion[]> {
		const binding = resolveMemoryCaller(context);
		if (binding.off) return [];
		const completions: UrlCompletion[] = [];
		if (binding.backend === 'local') {
			completions.push({ value: MEMORY_NAMESPACE, description: '项目记忆摘要' });
			// info 路径级候选：记忆根下顶层文件名（根存在时）
			const cwd = context?.cwd ?? binding.entry?.cwd;
			const root = cwd ? memoryRootForCwd(cwd) : undefined;
			if (root) {
				try {
					const entries = await fs.readdir(root, { withFileTypes: true });
					for (const entry of entries) {
						if (entry.isFile()) completions.push({ value: entry.name });
					}
				} catch {
					// info 根缺失：无路径级候选
				}
			}
		}
		// info mnemopi 可用：<memory-id> 占位 + 实际 id 候选
		const mnemopiAvailable = binding.legacy
			? currentBackendId() === 'mnemopi' ||
				(sessionRegistry?.list().some((entry) => entry.backendId === 'mnemopi') ?? false)
			: binding.backend === 'mnemopi';
		if (mnemopiAvailable) {
			completions.push({ value: '<memory-id>', description: '按 recall 得到的 id 读取完整记忆行' });
			const cwd = context?.cwd ?? binding.entry?.cwd;
			if (cwd && memoryUrlProvider?.listIds) {
				for (const id of await memoryUrlProvider.listIds(cwd)) {
					completions.push({ value: id });
				}
			}
		}
		return completions;
	}
}
