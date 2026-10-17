/**
 * proc:// 协议 handler：后台任务状态读取与控制写操作。
 *
 * URL 形态：
 * - proc://：任务列表
 * - proc://<id>：任务状态
 * - proc://<id>/kill：终止（content 可省略，cancels 语义）
 * - proc://<id>/stdin：写输入
 *
 * 数据源经 AsyncJobControlProvider 缝注入（对接 ideAsyncJobs/asyncJobManagerCore）。
 * 上游 launch/services（守护服务）yuna 无对等物，仅覆盖 job 分支（不硬造）。
 */
import type {
	InternalResource,
	InternalUrl,
	InternalWriteResult,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
	UrlToolSession,
	UrlToolTier,
} from './ideUrlRouterTypes';
import { PROC_PROMPT_DOC } from './ideUrlPromptDocs';

/** 后台任务视图（provider 供给的最小形状） */
export interface IdeAsyncJobView {
	/** 任务 id */
	id: string;
	/** 展示标题 */
	title: string;
	/** 状态（running/finished/failed/killed 等） */
	status: string;
	/** 最近输出片段 */
	summary?: string;
}

/** 异步任务控制提供方缝 */
export interface AsyncJobControlProvider {
	/** 全部任务视图 */
	listJobs(): IdeAsyncJobView[];
	/** 按 id 查任务；不存在 undefined */
	getJob(jobId: string): IdeAsyncJobView | undefined;
	/** 终止任务；目标不存在返回 false */
	killJob(jobId: string): boolean | Promise<boolean>;
	/** 向任务写 stdin；目标不存在或已终态返回 false */
	sendStdin(jobId: string, input: string): boolean | Promise<boolean>;
}

/** 进程级提供方（装配侧注入） */
let jobProvider: AsyncJobControlProvider | undefined;

/**
 * 注入异步任务控制提供方。
 * @param provider 提供方实现
 */
export function setAsyncJobControlProvider(provider: AsyncJobControlProvider | undefined): void {
	jobProvider = provider;
}

/** proc:// 写子路径枚举（空路径 = stdin：与上游「proc://<id> 写内容即输入」语义一致） */
type ProcWriteAction = 'kill' | 'stdin' | 'mode';

/**
 * 解析写子路径；非法动作抛错。
 * 空路径（proc://<id>）按 stdin 处理（写内容即向任务输入）。
 * @param url 已解析 URL
 * @returns 任务 id 与动作
 */
function parseWriteTarget(url: InternalUrl): { jobId: string; action: ProcWriteAction } {
	const jobId = url.rawHost || url.hostname;
	if (!jobId) {
		throw new Error('proc:// 写需要目标：proc://<id>（内容作为 stdin）、proc://<id>/kill 或 proc://<id>/mode');
	}
	const rawPathname = url.rawPathname ?? url.pathname;
	const action = rawPathname.replace(/^\//, '');
	// info 空路径 = stdin（默认写语义）
	if (action === '') return { jobId, action: 'stdin' };
	if (action !== 'kill' && action !== 'stdin' && action !== 'mode') {
		throw new Error(`Unknown proc:// write action: ${action}。支持 stdin（默认）、kill 与 mode。`);
	}
	return { jobId, action };
}

/**
 * proc:// 协议 handler。
 * kill 免 content 且按 cancels 语义过 plan 门（审批仍走 tier）。
 */
export class IdeProcUrlHandler implements ProtocolHandler {
	readonly scheme = 'proc';
	readonly spec: SchemeSpec = {
		backing: 'device',
		selectors: 'lines',
		immutable: true,
		write: {
			via: 'handler',
			payload: 'verbatim',
			// info 任务控制属工作区变更（上游语义）
			scope: 'workspace',
			tier: () => 'exec',
			// info kill 免 content（cancels 语义：过 plan 门等同 coordination）
			contentOptional: (url) => (url.rawPathname ?? '').replace(/^\//, '') === 'kill',
			cancels: (url) => (url.rawPathname ?? '').replace(/^\//, '') === 'kill',
		},
	};

	/** 文档面：恒广告（后台任务面恒存在） */
	promptDoc(): string | undefined {
		return PROC_PROMPT_DOC;
	}

	/**
	 * 解析任务资源：列表或单任务状态。
	 * @param url 已解析 URL
	 * @param _context 未用上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, _context?: ResolveContext): Promise<InternalResource> {
		if (!jobProvider) {
			throw new Error('proc:// 异步任务提供方未注入（装配侧未接线）。');
		}
		const jobId = url.rawHost || url.hostname;
		// info 裸 proc://：任务列表
		if (!jobId) {
			const jobs = jobProvider.listJobs();
			const lines = jobs.map((job) => `- proc://${job.id} — ${job.title}（${job.status}）`);
			const content = `# 后台任务\n\n${lines.length > 0 ? lines.join('\n') : '（无后台任务）'}\n\n终止：write proc://<id>/kill；写输入：write proc://<id>/stdin。\n`;
			return { url: url.href, content, contentType: 'text/markdown', immutable: true };
		}
		const job = jobProvider.getJob(jobId);
		if (!job) {
			throw new Error(`Unknown background job: ${jobId}。可用任务见 proc:// 列表。`);
		}
		const content = [
			`# ${job.title}`,
			'',
			`- id: ${job.id}`,
			`- status: ${job.status}`,
			job.summary ? `\n## 最近输出\n\n${job.summary}` : '',
		].join('\n');
		return { url: url.href, content, contentType: 'text/markdown', immutable: true };
	}

	/**
	 * 写路径：kill / stdin。
	 * @param url 已解析 URL
	 * @param content 写入内容（stdin 输入；kill 可省略）
	 * @param context 写上下文
	 * @returns 写结果（details.proc 供渲染卡片）
	 */
	async write(
		url: InternalUrl,
		content: string,
		_context?: ResolveContext & { signal?: AbortSignal },
	): Promise<InternalWriteResult> {
		if (!jobProvider) {
			throw new Error('proc:// 异步任务提供方未注入（装配侧未接线）。');
		}
		const { jobId, action } = parseWriteTarget(url);
		const job = jobProvider.getJob(jobId);
		if (!job) {
			throw new Error(`Unknown background job: ${jobId}。可用任务见 proc:// 列表。`);
		}
		if (action === 'kill') {
			const ok = await jobProvider.killJob(jobId);
			const text = ok ? `已终止 ${jobId}（${job.title}）。` : `${jobId} 终止失败（可能已终态）。`;
			return {
				content: [{ type: 'text', text }],
				details: { proc: { jobId, action, summary: text } },
			};
		}
		// info mode：yuna 异步任务为一次性 Promise 编排，无驻留模式概念（诚实拒绝）
		if (action === 'mode') {
			throw new Error(
				`proc://${jobId}/mode 不可用：当前后台任务为一次性编排，不支持驻留模式（persist/session/detached）。终止用 proc://${jobId}/kill。`,
			);
		}
		// info stdin 需要非空内容
		if (!content || content.length === 0) {
			throw new Error(`proc://${jobId}/stdin 需要非空 content。`);
		}
		const ok = await jobProvider.sendStdin(jobId, content);
		const text = ok ? `已写入 ${jobId} stdin（${content.length} 字符）。` : `${jobId} 写入失败（可能已终态）。`;
		return {
			content: [{ type: 'text', text }],
			details: { proc: { jobId, action, summary: text } },
		};
	}

	/**
	 * 写门 tier（spec.write.tier 的显式引用形态，供测试与策略查询）。
	 * @param _url 已解析 URL
	 * @param _content 写入内容
	 * @param _session 工具会话
	 * @returns exec 档（任务控制是特权操作）
	 */
	tierOf(_url: InternalUrl, _content: string | undefined, _session: UrlToolSession | undefined): UrlToolTier {
		return 'exec';
	}
}
