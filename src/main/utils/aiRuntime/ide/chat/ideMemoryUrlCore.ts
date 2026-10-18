/**
 * memory:// 协议 handler：记忆文件根读取。
 *
 * URL 形态：
 * - memory://root：默认记忆摘要文件
 * - memory://root/<path>：记忆根内相对路径
 *
 * yuna 对等物 = 工作区 `.yuna/memory` 记忆目录（本地文件后端）。
 * 上游多后端门禁矩阵（mnemopi/hindsight）中 yuna 无对等物，按 local-only
 * 简化：namespace 仅 root，`memory://<id>` 形态给纠正指引（不硬造后端）。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import {
	buildDirectoryResource,
	containedRealPath,
	contentTypeForPath,
	validateRelativePath,
} from './ideUrlFsResourceCore';
import type {
	InternalResource,
	InternalUrl,
	LocateOptions,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
} from './ideUrlRouterTypes';
import { MEMORY_PROMPT_DOC } from './ideUrlPromptDocs';

/** 默认记忆摘要文件（裸 memory://root 指向） */
const DEFAULT_MEMORY_FILE = 'memory_summary.md';

/** 唯一支持的命名空间（local-only 简化） */
const MEMORY_NAMESPACE = 'root';

/** `memory://<id>` 非文件形态的纠正指引（防模型误寻址后跑偏） */
const ID_UNADDRESSABLE =
	'memory://<id> 形态在当前记忆后端下不可寻址。请用 memory://root/<path> 读取记忆文件，或用 memory_read 工具按索引文件名读取。';

/** hindsight 后端的纠正指引（无本地可寻址文件） */
const HINDSIGHT_GUIDANCE =
	'当前为 hindsight 记忆后端：memory://<id> 不可直接寻址。请用记忆召回工具按查询检索，或在设置中切换 memory.backend。';

/** 记忆后端寻址提供方缝（装配侧注入；默认 local 文件后端） */
export interface MemoryUrlProvider {
	/** 当前记忆后端 id */
	backendId(): string;
	/** mnemopi 按 id 作用域查找（命中返回内容；未命中 undefined） */
	findById?(cwd: string, id: string): Promise<string | undefined>;
	/** 当前后端可见的 id 候选（complete 用） */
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

/** 当前记忆后端 id（未注入时按 local 文件后端） */
function currentBackendId(): string {
	return memoryUrlProvider?.backendId() ?? 'local';
}

/** 解析 `memory://<id>` 命名空间（多后端：mnemopi 作用域查找 / hindsight 指引 / local 拒绝） */
async function resolveIdNamespace(id: string, context?: ResolveContext): Promise<InternalResource> {
	const backend = currentBackendId();
	if (backend === 'hindsight') {
		throw new Error(HINDSIGHT_GUIDANCE);
	}
	if (backend === 'mnemopi') {
		const cwd = context?.cwd;
		if (!cwd) {
			throw new Error('memory:// 需要调用方工作区上下文（cwd）以定位记忆 bank。');
		}
		const content = await memoryUrlProvider?.findById?.(cwd, id);
		if (content === undefined) {
			throw new Error(`mnemopi 未命中记忆 id：${id}。可用 id 见 complete 候选。`);
		}
		return {
			url: `memory://${id}`,
			content,
			contentType: 'text/plain',
			size: Buffer.byteLength(content, 'utf-8'),
			shape: 'value',
			immutable: true,
		};
	}
	throw new Error(`${ID_UNADDRESSABLE}（收到 namespace: ${id}）`);
}

/**
 * 记忆根解析：调用方上下文 cwd（工作区根） → `<cwd>/.yuna/memory`。
 * 多会话正确性：根钉到发起调用的会话 cwd，子代理与主会话可不同根。
 * @param context 调用方上下文
 * @returns 记忆根绝对路径
 */
function memoryRootForContext(context: ResolveContext | undefined): string {
	const cwd = context?.cwd;
	if (!cwd) {
		throw new Error('memory:// 需要调用方工作区上下文（cwd）以定位记忆根。');
	}
	return path.join(path.resolve(cwd), '.yuna', 'memory');
}

/**
 * 把 memory:// URL 解析为记忆根下绝对路径。
 * @param url 已解析 URL
 * @param memoryRoot 记忆根
 * @returns 目标绝对路径
 */
function resolveMemoryUrlToPath(url: InternalUrl, memoryRoot: string): string {
	const namespace = url.rawHost || url.hostname;
	if (!namespace) {
		throw new Error('memory:// URL requires a namespace: memory://root');
	}
	// info local-only：仅 root 命名空间；其余按 id 形态给纠正指引
	if (namespace !== MEMORY_NAMESPACE) {
		throw new Error(`${ID_UNADDRESSABLE}（收到 namespace: ${namespace}）`);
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
 * memory:// 协议 handler（local 文件后端）。
 */
export class IdeMemoryUrlHandler implements ProtocolHandler {
	readonly scheme = 'memory';
	readonly spec: SchemeSpec = {
		backing: 'file',
		selectors: 'lines',
		immutable: true,
		linkable: true,
	};

	/** 文档面：恒广告（本地记忆根在会话中恒可用） */
	promptDoc(): string | undefined {
		return MEMORY_PROMPT_DOC;
	}

	/**
	 * 解析记忆资源（调用方 cwd 钉根；根缺失按未命中处理）。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		// info 多后端：非 root 命名空间按 id 形态分派（mnemopi 作用域查找 / hindsight 指引 / local 拒绝）
		const namespace = url.rawHost || url.hostname;
		if (namespace && namespace !== MEMORY_NAMESPACE) {
			return resolveIdNamespace(namespace, context);
		}
		// info root 门禁：仅 local 文件后端可读 root
		const backend = currentBackendId();
		if (backend !== 'local') {
			throw new Error(`memory://root 仅在 local 记忆后端可读（当前后端：${backend}）。`);
		}
		const memoryRoot = memoryRootForContext(context);
		const resource = await tryResolveInRoot(url, memoryRoot);
		if (resource) return resource;
		throw new Error(`Memory file not found: ${url.href}（记忆根：${memoryRoot}）`);
	}

	/**
	 * 定位记忆文件/目录；options.directory 把裸 memory://root 映射到记忆根目录。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @param options 定位选项
	 * @returns 本地路径；未命中 null
	 */
	async locate(url: InternalUrl, context?: ResolveContext, options?: LocateOptions): Promise<string | null> {
		// info 非 root 命名空间 / 非 local 后端：无本地承载文件
		const namespace = url.rawHost || url.hostname;
		if (namespace && namespace !== MEMORY_NAMESPACE) return null;
		if (currentBackendId() !== 'local') return null;
		const memoryRoot = memoryRootForContext(context);
		const located = await locateInRoot(url, memoryRoot, options?.directory === true);
		return located?.real ?? null;
	}

	/**
	 * 记忆路径同步定位（渲染层 linkable 用）：裸 URL 定位根，带路径则定位具体文件。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 路径；无法解析 undefined
	 */
	locateSync(url: InternalUrl, context?: ResolveContext): string | undefined {
		let memoryRoot: string;
		try {
			memoryRoot = memoryRootForContext(context);
		} catch {
			return undefined;
		}
		try {
			// info 裸 memory://root → 根；带路径 → 根下解析（含 create 语义外的纯词法定位）
			return resolveMemoryUrlToPath(url, memoryRoot);
		} catch {
			return undefined;
		}
	}

	/**
	 * 补全候选：记忆根下顶层文件名（快速本地）。
	 * @param _query 未用查询
	 * @param context 调用方上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<Array<{ value: string }>> {
		// info mnemopi 后端：列出作用域记忆 id 候选
		if (currentBackendId() === 'mnemopi') {
			const cwd = context?.cwd;
			if (!cwd) return [];
			const ids = (await memoryUrlProvider?.listIds?.(cwd)) ?? [];
			return ids.map((id) => ({ value: id }));
		}
		let memoryRoot: string;
		try {
			memoryRoot = memoryRootForContext(context);
		} catch {
			return [];
		}
		let entries: Array<{ name: string; isFile(): boolean }>;
		try {
			entries = await fs.readdir(memoryRoot, { withFileTypes: true });
		} catch {
			return [];
		}
		return entries.filter((entry) => entry.isFile()).map((entry) => ({ value: entry.name }));
	}
}
