/**
 * 命令通道 URL 文件系统测试夹具：真实路由器 + 真实 handler + 真实临时目录。
 *
 * 不做 mock：local:// 走生产 handler 与真实磁盘，out:// 走生产 handler 与
 * 真实回复通道开关，门禁/虚拟目录用本文件的最小真实 handler（内联协议
 * 实现，不打桩被测逻辑）。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeUrlRouter } from '../../../ideUrlRouterCore';
import { IdeLocalUrlHandler } from '../../../ideLocalUrlCore';
import { IdeOutUrlHandler, isOutRepliesActive, setOutRepliesActive } from '../../../ideOutUrlCore';
import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
	SchemeWritePolicy,
	UrlDirectoryEntry,
} from '../../../ideUrlRouterTypes';
import { IdeUrlShellFsSession } from '../../urlShellFsCore';
import type { UrlShellFsSessionOptions } from '../../types';

/** 夹具会话的回复收集器 */
export interface ReplyCollector {
	/** 已投递的回复文本（按序） */
	texts: string[];
	/** 回复回调（传给会话） */
	onReply: (text: string) => void;
}

/** 夹具句柄 */
export interface UrlShellFixture {
	/** 独立路由器实例（不污染进程单例） */
	router: IdeUrlRouter;
	/** local:// 根（真实临时目录） */
	localRoot: string;
	/** 会话基础上下文 */
	baseContext: ResolveContext;
	/** 回复收集器 */
	replies: ReplyCollector;
	/** 构造会话（缺省档位 write + 收集器回复） */
	makeSession(options?: Partial<UrlShellFsSessionOptions>): IdeUrlShellFsSession;
	/** 清理：恢复回复通道开关 + 删除临时根 */
	dispose(): Promise<void>;
}

/**
 * 创建测试夹具。
 * @returns 夹具句柄
 */
export async function createUrlShellFixture(): Promise<UrlShellFixture> {
	// info 真实临时根：hello 文档 + docs 目录树（glob 与 cd 用）
	const localRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'urlshell-fixture-'));
	await fs.mkdir(path.join(localRoot, 'docs', 'nested'), { recursive: true });
	await fs.writeFile(path.join(localRoot, 'hello.txt'), 'hello url shell\n', 'utf8');
	await fs.writeFile(path.join(localRoot, 'docs', 'a.md'), '# a\n', 'utf8');
	await fs.writeFile(path.join(localRoot, 'docs', 'b.md'), '# b\n', 'utf8');
	await fs.writeFile(path.join(localRoot, 'docs', 'nested', 'deep.md'), '# deep\n', 'utf8');

	const router = new IdeUrlRouter();
	router.register(new IdeLocalUrlHandler());
	router.register(new IdeOutUrlHandler());
	router.register(new FileWriteGateHandler('shx', localRoot, () => 'exec'));
	router.register(new FileWriteGateHandler('shd', localRoot, () => ({ tier: 'write', policy: 'deny', reason: 'shd is closed to shell writes' })));
	router.register(new ExecReadTierHandler());
	router.register(new VirtualDocHandler());
	router.register(new ReadDirectoryOnlyHandler());
	router.register(new HandlerWriteHandler());
	router.register(new McpMissHandler());
	router.register(new TransportUrlHandler());
	// info containment 校验用：根内条目正常定位，out/* 故意逃出根
	const escRoot = path.join(localRoot, 'esc-root');
	const escOutside = await fs.mkdtemp(path.join(os.tmpdir(), 'urlshell-esc-outside-'));
	await fs.mkdir(path.join(escRoot, 'in'), { recursive: true });
	await fs.mkdir(path.join(escOutside, 'sub'), { recursive: true });
	router.register(new EscapeRootHandler(escRoot, escOutside));

	// info 恢复生产侧回复通道开关原值（进程级状态）
	const previousReplies = isOutRepliesActive();
	setOutRepliesActive(true);

	const baseContext: ResolveContext = {
		localProtocolOptions: { sessionId: 'urlshell-test', overrideRoot: localRoot },
	};
	const replies: ReplyCollector = { texts: [], onReply: (text) => void replies.texts.push(text) };

	return {
		router,
		localRoot,
		baseContext,
		replies,
		makeSession(options) {
			return new IdeUrlShellFsSession({
				context: baseContext,
				tier: 'write',
				router,
				// info 引号策略跟随真实平台：Windows 用 cmd，其余用 posix
				shellFamily: process.platform === 'win32' ? 'cmd' : 'posix',
				onReply: replies.onReply,
				...options,
			});
		},
		async dispose() {
			setOutRepliesActive(previousReplies);
			await fs.rm(localRoot, { recursive: true, force: true });
			await fs.rm(escOutside, { recursive: true, force: true });
		},
	};
}

/** 从 URL 拼出相对路径（authority + pathname；测试 handler 用） */
function urlRelative(url: InternalUrl): string {
	return `${url.hostname}${url.pathname}`.replace(/^\/+/, '');
}

/** 定位到根内路径的公共实现（测试 handler 用） */
function locateUnder(rootDir: string, url: InternalUrl): string {
	return path.join(rootDir, ...urlRelative(url).split('/').filter(Boolean));
}

/** 写门禁参数化的 file-backed 测试 handler（超档 exec / 显式 deny 两态共用） */
class FileWriteGateHandler implements ProtocolHandler {
	/** 测试 scheme 名（shx=exec 档 / shd=deny 档） */
	readonly scheme: 'shx' | 'shd';
	/** 可变文件写；写审批档位由构造注入 */
	readonly spec: SchemeSpec;
	/** 根目录（构造注入） */
	readonly #rootDir: string;

	/**
	 * @param scheme 测试 scheme 名
	 * @param rootDir 宿主根目录
	 * @param tier 写审批档位/决策
	 */
	constructor(
		scheme: 'shx' | 'shd',
		rootDir: string,
		tier: SchemeWritePolicy['tier'],
	) {
		this.scheme = scheme;
		this.#rootDir = rootDir;
		this.spec = {
			backing: 'file',
			selectors: 'none',
			immutable: false,
			pathAuthority: true,
			write: { via: 'file', payload: 'text', scope: 'workspace', tier },
		};
	}

	/** 解析宿主路径内容 */
	async resolve(url: InternalUrl): Promise<InternalResource> {
		const content = await fs.readFile(locateUnder(this.#rootDir, url), 'utf8');
		return { url: url.href, content, contentType: 'text/plain' };
	}

	/** 定位宿主路径（create 语义：路径可不存在） */
	async locate(url: InternalUrl): Promise<string | null> {
		return locateUnder(this.#rootDir, url);
	}
}

/** 读档位为 exec 的虚拟测试 handler（读门禁用） */
class ExecReadTierHandler implements ProtocolHandler {
	readonly scheme = 'shr';
	/** 虚拟只读；读审批 exec（会话缺省档位 write 不够） */
	readonly spec: SchemeSpec = {
		backing: 'virtual',
		selectors: 'none',
		immutable: true,
		readTier: 'exec',
	};

	/** 渲染固定文本 */
	async resolve(url: InternalUrl): Promise<InternalResource> {
		return { url: url.href, content: `shr:${url.hostname}`, contentType: 'text/plain' };
	}
}

/** 虚拟文档测试 handler：resolve 渲染内容 + enumerate 展开叶子（虚拟 glob/物化用） */
class VirtualDocHandler implements ProtocolHandler {
	readonly scheme = 'vmd';
	/** 虚拟只读文档 */
	readonly spec: SchemeSpec = {
		backing: 'virtual',
		selectors: 'none',
		immutable: true,
	};

	/**
	 * 渲染文档内容（guide 目录按目录渲染）。
	 * @param url 已解析 URL
	 * @returns 渲染资源
	 */
	async resolve(url: InternalUrl): Promise<InternalResource> {
		const rel = urlRelative(url);
		if (rel === 'guide' || rel === '') {
			return { url: url.href, content: '(virtual dir)', contentType: 'text/plain', isDirectory: true };
		}
		return { url: url.href, content: `content:${rel}`, contentType: 'text/plain' };
	}

	/**
	 * 叶子枚举（两份文档，驱动虚拟 glob 与目录物化；内容与 resolve 一致）。
	 * @param url 已解析 URL
	 * @returns 叶子列表
	 */
	async enumerate(url: InternalUrl): Promise<Array<{ url: string; content: string }>> {
		void url;
		return [
			{ url: 'vmd://guide/step1.md', content: 'content:guide/step1.md' },
			{ url: 'vmd://guide/step2.md', content: 'content:guide/step2.md' },
		];
	}
}

/** 仅 readDirectory 的虚拟目录测试 handler（readDirectory 钩子消费用） */
class ReadDirectoryOnlyHandler implements ProtocolHandler {
	readonly scheme = 'vdr';
	/** 虚拟只读目录 */
	readonly spec: SchemeSpec = {
		backing: 'virtual',
		selectors: 'none',
		immutable: true,
	};

	/**
	 * 渲染条目内容（目录按目录渲染）。
	 * @param url 已解析 URL
	 * @returns 渲染资源
	 */
	async resolve(url: InternalUrl): Promise<InternalResource> {
		const rel = urlRelative(url);
		if (rel === '' || rel === 'sub') {
			return { url: url.href, content: '(dir)', contentType: 'text/plain', isDirectory: true };
		}
		return { url: url.href, content: `file:${rel}`, contentType: 'text/plain' };
	}

	/**
	 * 结构化目录条目（无 enumerate，只走 readDirectory 钩子）。
	 * @param url 已解析 URL
	 * @returns 即时子条目
	 */
	async readDirectory(url: InternalUrl): Promise<UrlDirectoryEntry[]> {
		const rel = urlRelative(url);
		if (rel === '') {
			return [
				{ name: 'a.txt', fileType: 'file' },
				{ name: 'sub', fileType: 'dir' },
			];
		}
		if (rel === 'sub') return [{ name: 'b.txt', fileType: 'file' }];
		// info 文件或未知路径：按非目录报错（目录探针据此判文件）
		throw new Error(`Not a directory: ${url.href}`);
	}
}

/** handler 自有写通道的测试设备 handler（shell 写拒绝语义用） */
class HandlerWriteHandler implements ProtocolHandler {
	readonly scheme = 'hwh';
	/** 设备型写：经 handler 钩子执行，shell 侧必须只读 */
	readonly spec: SchemeSpec = {
		backing: 'device',
		selectors: 'none',
		immutable: false,
		write: { via: 'handler', payload: 'verbatim', scope: 'workspace', tier: () => 'read' },
	};

	/** 读恒拒绝（测试只覆盖写路径） */
	async resolve(url: InternalUrl): Promise<InternalResource> {
		throw new Error(`hwh:// is write-only: ${url.href}`);
	}

	/** 写钩子成功回执 */
	async write(): Promise<void> {
		return undefined;
	}
}

/** MCP 资源未命中测试 handler（errno 归 ENOENT 用） */
class McpMissHandler implements ProtocolHandler {
	readonly scheme = 'mpm';
	/** 虚拟只读：解析恒报 MCP 资源未命中 */
	readonly spec: SchemeSpec = {
		backing: 'virtual',
		selectors: 'none',
		immutable: true,
	};

	/**
	 * 恒抛 MCP 资源未命中消息（与生产 mcp handler 未命中文案同形）。
	 * @param url 已解析 URL
	 * @returns 永不返回
	 */
	async resolve(url: InternalUrl): Promise<InternalResource> {
		throw new Error(`No MCP server has resource "${url.href}".\n\nAvailable resources:\n- mcp://demo/a`);
	}
}

/** 传输类 scheme 测试 handler（shellRewrite:false：外部命令参数不接管） */
class TransportUrlHandler implements ProtocolHandler {
	readonly scheme = 'ssh';
	/** 传输类虚拟资源：声明 shellRewrite:false */
	readonly spec: SchemeSpec = {
		backing: 'remote',
		selectors: 'none',
		immutable: true,
		shellRewrite: false,
	};

	/**
	 * 渲染固定文本（正常不会进入：命令改写应放行）。
	 * @param url 已解析 URL
	 * @returns 渲染资源
	 */
	async resolve(url: InternalUrl): Promise<InternalResource> {
		return { url: url.href, content: `ssh:${url.hostname}`, contentType: 'text/plain' };
	}
}

/** 根外逃逸测试 handler（cwd containment 校验用）：out/* 定位到根目录之外 */
class EscapeRootHandler implements ProtocolHandler {
	readonly scheme = 'esc';
	/** 可变 file-backed：写档位 read（只验证读/containment 路径） */
	readonly spec: SchemeSpec = {
		backing: 'file',
		selectors: 'none',
		immutable: false,
		pathAuthority: true,
		linkable: true,
		write: { via: 'file', payload: 'text', scope: 'sandbox', tier: () => 'read' },
	};
	/** 声明根目录 */
	readonly #rootDir: string;
	/** 根外目录（out/* 的逃逸目标） */
	readonly #outsideDir: string;

	/**
	 * @param rootDir 声明根目录
	 * @param outsideDir 根外目录
	 */
	constructor(rootDir: string, outsideDir: string) {
		this.#rootDir = rootDir;
		this.#outsideDir = outsideDir;
	}

	/** 按定位规则读取条目内容 */
	async resolve(url: InternalUrl): Promise<InternalResource> {
		const target = await this.locate(url);
		const content = target === null ? '' : await fs.readFile(target, 'utf8');
		return { url: url.href, content, contentType: 'text/plain' };
	}

	/** out/* 逃出声明根，其余条目落在根内 */
	async locate(url: InternalUrl): Promise<string | null> {
		const rel = urlRelative(url);
		if (rel.startsWith('out/')) return path.join(this.#outsideDir, ...rel.split('/').slice(1));
		return path.join(this.#rootDir, ...rel.split('/').filter(Boolean));
	}

	/** 同步定位（sandbox 写策略不变量要求） */
	locateSync(url: InternalUrl): string {
		const rel = urlRelative(url);
		if (rel.startsWith('out/')) return path.join(this.#outsideDir, ...rel.split('/').slice(1));
		return path.join(this.#rootDir, ...rel.split('/').filter(Boolean));
	}
}