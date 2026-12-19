/**
 * 命令通道 URL 文件系统会话内核（对外主入口）。
 *
 * yuna 的 run_command 把命令交给真实 shell 进程执行，没有内嵌文件系统
 * 挂载点；本会话以「执行前改写 + 执行后投递」形态提供 scheme:// 能力：
 * - prepareCommand：把命令中的 URL 操作数（重定向/普通词/cd/glob）改写为
 *   file-backed locate 出的真实路径或渲染资源物化的临时路径，out:// 改写为
 *   临时回复槽文件；
 * - finalize：按序投递回复槽内容并清理临时目录；取消态只清理不投递。
 * 路径解析在 UrlShellPathResolver，操作数分派在 urlShellOperandCore，
 * 元数据查询在 urlShellQueryCore，回复通道在 urlShellReplySinkCore。
 */
import { IdeUrlRouter } from '../ideUrlRouterCore';
import {
	UrlShellPathResolver,
	type UrlShellPathResolverOptions,
} from './urlShellPathResolverCore';
import type { UrlShellOperandContext } from './urlShellOperandCore';
import {
	resolveUrlCdTarget,
	resolveUrlInputTarget,
	resolveUrlOperands,
	resolveUrlWriteTarget,
} from './urlShellOperandCore';
import {
	readUrlShellPrefix,
	resolveUrlShellCwd,
	resolveUrlShellReadPath,
	statUrlShellPath,
	type UrlShellQueryContext,
} from './urlShellQueryCore';
import { UrlShellReplyChannel } from './urlShellReplySinkCore';
import { assertUrlShellWriteTierAllowed } from './urlShellRouteCore';
import { linkUrlShellEntry, renameUrlShellEntry, type UrlShellMutateContext } from './urlShellMutateCore';
import { UrlShellTempStore } from './urlShellTempCore';
import { rewriteUrlShellCommand, type UrlShellRewriteDeps } from './urlShellRewriteCore';
import { UrlFsError } from './types';
import type {
	PreparedUrlShellCommand,
	UrlShellFamily,
	UrlShellFileStat,
	UrlShellFinalizeResult,
	UrlShellFsSessionOptions,
} from './types';

/**
 * 命令通道 URL 文件系统会话（每轮命令运行构造一个实例）。
 */
export class IdeUrlShellFsSession {
	/** 路径解析引擎（路由/定位/物化） */
	readonly #resolver: UrlShellPathResolver;
	/** 操作数解析上下文（位置分派 + 写门禁） */
	readonly #operands: UrlShellOperandContext;
	/** 回复通道（write-only 句柄 + finalize 投递） */
	readonly #reply: UrlShellReplyChannel;
	/** 临时目录管理 */
	readonly #temp: UrlShellTempStore;
	/** 改写引号族 */
	readonly #shellFamily: UrlShellFamily;

	/**
	 * @param options 会话选项（上下文、档位、审批缝、回复回调）
	 */
	constructor(options: UrlShellFsSessionOptions) {
		const router: IdeUrlRouter = options.router ?? IdeUrlRouter.instance();
		const resolverOptions: UrlShellPathResolverOptions = {
			router,
			context: options.context,
			tier: options.tier,
		};
		this.#resolver = new UrlShellPathResolver(resolverOptions);
		this.#reply = new UrlShellReplyChannel({
			router,
			context: options.context,
			onReply: options.onReply,
		});
		this.#operands = {
			resolver: this.#resolver,
			router,
			tier: options.tier,
			session: options.context.session,
			requestApproval: options.requestApproval,
			replyEnabled: this.#reply.replyEnabled,
		};
		// info 临时根目录：会话选项可注入受控目录（缺省系统临时目录）
		const tempRootDir = options.tempRootDir;
		this.#temp = new UrlShellTempStore(
			tempRootDir === undefined ? undefined : { resolveRootDir: () => tempRootDir },
		);
		this.#shellFamily = options.shellFamily ?? 'posix';
	}

	/**
	 * 把命令中的 scheme:// 操作数改写为宿主路径（执行前调用）。
	 * @param command 原始命令文本
	 * @returns 改写产物（交真实 shell 执行，完成后 finalize 消费）
	 */
	async prepareCommand(command: string): Promise<PreparedUrlShellCommand> {
		// info 本次改写专用临时根目录（惰性：无物化不创建）
		let tempDir: string | null = null;
		const provideTempDir = async (): Promise<string> => {
			if (tempDir === null) tempDir = await this.#temp.create();
			return tempDir;
		};
		const deps: UrlShellRewriteDeps = {
			shellFamily: this.#shellFamily,
			isUrlTarget: (value) => this.#resolver.isShellRewritableUrl(value),
			createTempDir: () => provideTempDir(),
			resolveOperands: (url, quoted) => resolveUrlOperands(this.#operands, url, quoted, provideTempDir),
			resolveInputTarget: (url) => resolveUrlInputTarget(this.#operands, url, provideTempDir),
			resolveWriteTarget: (url, sinks, getTempDir) =>
				resolveUrlWriteTarget(this.#operands, url, sinks, getTempDir),
			resolveCdTarget: (url, quoted) => resolveUrlCdTarget(this.#operands, url, quoted, provideTempDir),
		};
		const result = await rewriteUrlShellCommand(deps, command);
		return {
			original: command,
			command: result.command,
			rewritten: result.rewritten,
			tempDir,
			replySinks: result.replySinks,
		};
	}

	/**
	 * 执行完成后收尾：投递 out:// 回复槽（取消时丢弃）并清理临时目录。
	 * @param prepared prepareCommand 的产物
	 * @param options 收尾选项（cancelled 时不投递）
	 * @returns 已投递回复与面向模型的提示
	 */
	async finalize(
		prepared: PreparedUrlShellCommand,
		options?: { cancelled?: boolean },
	): Promise<UrlShellFinalizeResult> {
		try {
			return await this.#reply.finalizeSinks(prepared.replySinks, options?.cancelled === true);
		} finally {
			await this.#temp.cleanup(prepared.tempDir);
		}
	}

	/**
	 * 查询条目元数据（URL 或宿主路径；跟随 symlink）。
	 * @param input URL 或宿主路径
	 * @returns 条目元数据
	 */
	async stat(input: string): Promise<UrlShellFileStat> {
		return statUrlShellPath(this.#queryContext(), input);
	}

	/**
	 * 读取文件前若干字节（URL 或宿主路径；目录报 EISDIR）。
	 * @param input URL 或宿主路径
	 * @param maxBytes 读取上限（字节）
	 * @returns 前缀字节
	 */
	async readPrefix(input: string, maxBytes: number): Promise<Uint8Array> {
		return readUrlShellPrefix(this.#queryContext(), input, maxBytes);
	}

	/**
	 * 解析 URL 工作目录为宿主目录路径（供真实 shell 进入）。
	 * @param input 层级 URL
	 * @returns 宿主目录路径
	 */
	async resolveCwd(input: string): Promise<string> {
		return resolveUrlShellCwd(this.#queryContext(), input);
	}

	/**
	 * 解析单个读操作数为宿主路径（无 glob；虚拟资源物化到会话临时目录）。
	 * @param input 层级 URL
	 * @returns 宿主路径
	 */
	async resolvePath(input: string): Promise<string> {
		return resolveUrlShellReadPath(this.#queryContext(), input);
	}

	/**
	 * 同 scheme rename（跨 scheme 报 EXDEV；目标经写档位门禁）。
	 * @param from 源 URL
	 * @param to 目标 URL
	 */
	async rename(from: string, to: string): Promise<void> {
		await renameUrlShellEntry(this.#mutateContext(), from, to);
	}

	/**
	 * 同 scheme link（跨 scheme 报 EXDEV；目标经写档位门禁）。
	 * @param from 源 URL
	 * @param to 目标 URL
	 */
	async link(from: string, to: string): Promise<void> {
		await linkUrlShellEntry(this.#mutateContext(), from, to);
	}

	/**
	 * 打开 out:// 回复槽（档位门禁经审批缝；档位通过后才开句柄）。
	 * @param url 回复目标 URL
	 * @returns 句柄号
	 */
	async openReply(url: string): Promise<number> {
		const route = this.#resolver.route(url);
		// info 非 reply 档：句柄语义只服务回复 URL
		if (route.spec.write?.scope !== 'reply') {
			throw new UrlFsError('EINVAL', `Not a reply URL: ${url}`);
		}
		// info 用户回复回调未注入：回复写不可达
		if (!this.#reply.replyEnabled) {
			throw new UrlFsError(
				'EROFS',
				`${route.scheme}:// replies reach the user only from a foreground command: ${url}`,
			);
		}
		// info 写档位判定（超档经审批注入缝；缺省 fail-closed）
		await assertUrlShellWriteTierAllowed({
			router: this.#operands.router,
			url,
			route,
			tier: this.#operands.tier,
			session: this.#operands.session,
			requestApproval: this.#operands.requestApproval,
		});
		return this.#reply.open(url, route.spec.write?.maxBytes ?? Number.POSITIVE_INFINITY);
	}

	/**
	 * 向回复槽追加写入（只追加；超限置溢出并抛 EFBIG）。
	 * @param handle 句柄号
	 * @param data 写入内容
	 * @returns 本次写入字节数
	 */
	writeReply(handle: number, data: Uint8Array | string): number {
		const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
		return this.#reply.write(handle, bytes);
	}

	/**
	 * 关闭回复槽并投递（溢出/空白/中止的文本不投递）。
	 * @param handle 句柄号
	 * @returns 实际投递成功时 true
	 */
	async closeReply(handle: number): Promise<boolean> {
		return this.#reply.close(handle);
	}

	/**
	 * 清理本会话创建且未释放的临时目录（退出兜底；幂等）。
	 */
	async dispose(): Promise<void> {
		await this.#temp.dispose();
	}

	/**
	 * 组装查询上下文（stat/前缀读取/目录解析共用）。
	 * @returns 查询上下文
	 */
	#queryContext(): UrlShellQueryContext {
		return {
			resolver: this.#resolver,
			signal: this.#resolver.context.signal,
			sharedTempDir: () => this.#temp.shared(),
		};
	}

	/**
	 * 组装变更上下文（rename/link 共用；门禁字段与操作数上下文同口径）。
	 * @returns 变更上下文
	 */
	#mutateContext(): UrlShellMutateContext {
		return {
			resolver: this.#resolver,
			router: this.#operands.router,
			tier: this.#operands.tier,
			session: this.#operands.session,
			requestApproval: this.#operands.requestApproval,
		};
	}
}
