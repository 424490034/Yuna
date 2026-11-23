/**
 * mr:// 协议 handler：GitLab merge request diff 家族（glab CLI + SQLite 缓存）。
 *
 * URL 形态（尾部 diff 段锚定；GitLab 项目路径含嵌套 group 任意深度）：
 * - mr://<host>/<group…>/<project>/<iid>/diff[/all|/<i>]
 * - mr://<iid>/diff[/…] — 短形，项目由会话 cwd 的 git origin 解析
 * diff 读取经缓存（软 TTL 直读、超时后台刷新、刷新失败降级 stale 并附
 * 新鲜度注记）；缓存键含 host/project/iid。
 */
import {
	createExecFileCli,
	parsePositiveDecimalInt,
	renderDiffFamilyResource,
	resolveCwd,
	resolveDefaultRepo,
	splitInternalUrlSegments,
	type ForgeCli,
	type ForgeDiffFile,
} from './ideIssuePrUrlCore';
import {
	defaultForgeCache,
	formatFreshnessNote,
	writeCachedRowSerialized,
	type ForgeCacheApi,
	type ForgeCacheFetchContext,
} from './ideForgeCacheCore';
import { parseAndPersistForgeDiff } from './forgeDiffWorker/forgeDiffWorkerClient';
import { assertGitlabHostTrustedForEnvToken } from './ideMrEnvTokenGuardCore';
import { resolvePromptText } from '../prompts/builtinPromptCatalog';
import { MR_REFERENCE_DOC } from './ideUrlPromptDocs';
import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
	UrlCompletion,
} from './ideUrlRouterTypes';

/** glab CLI 实例（mr:// 数据源） */
export const glabCli: ForgeCli = createExecFileCli('glab');

/** mr:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-mr.md 一致） */
const FALLBACK_MR_PROMPT_DOC = [
	'mr://<iid>/diff — 读取 GitLab MR 变更文件清单；短形按会话 git origin 解析项目，需 glab CLI 在 PATH。',
	'diff 经本地缓存并注记新鲜度；完整路径与子路径语法见 help://read/urls。',
].join('\n');

/** mr:// 文档面解析（内置提示词目录优先，缺条目回退内置文本） */
function resolveMrPromptDoc(): string {
	try {
		return resolvePromptText('url.mr')?.text ?? FALLBACK_MR_PROMPT_DOC;
	} catch {
		return FALLBACK_MR_PROMPT_DOC;
	}
}

/** mr:// 文档面（数据源=urlscheme/url-mr.md） */
const MR_PROMPT_DOC = resolveMrPromptDoc();

/** GitLab host 段合法形态（含点的域名或 localhost） */
const GITLAB_HOST_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$|^localhost$/i;

/** GitLab 项目路径段合法形态（字母数字与 . _ -） */
const GITLAB_PATH_SEGMENT_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/;

/** mr:// 解析形态 */
export interface ParsedMrUrl {
	/** 完整项目引用（<host>/<namespace…>/<project>）；短形缺省 */
	project?: string;
	/** MR iid */
	iid: number;
	/** diff 家族模式 */
	mode: 'list' | 'all' | 'slice';
	/** 单文件序号（slice 模式，1 起） */
	index?: number;
}

/** 无效 mr:// URL 统一文案 */
const INVALID_MR_URL =
	'Invalid mr:// URL. Expected mr://<iid>/diff or mr://<host>/<group>/<project>/<iid>/diff, optionally followed by /all or /<i>.';

/**
 * 解析 mr:// URL（尾部 diff 段锚定）。
 * @param url 已解析 URL
 * @returns 解析形态
 */
export function parseMrUrl(url: InternalUrl): ParsedMrUrl {
	const host = url.rawHost || url.hostname;
	const all = [host, ...splitInternalUrlSegments(url, 'mr')];
	const last = all.length - 1;
	let iidIndex: number;
	let mode: ParsedMrUrl['mode'];
	let index: number | undefined;
	if (all[last] === 'diff') {
		mode = 'list';
		iidIndex = last - 1;
	} else if (all.length >= 2 && all[last - 1] === 'diff') {
		const sub = all[last] ?? '';
		iidIndex = last - 2;
		if (sub === 'all') {
			mode = 'all';
		} else {
			index = parsePositiveDecimalInt(sub);
			if (index === undefined) {
				throw new Error(`Invalid mr:// diff sub-path '${sub}'. Use 'all' or a 1-indexed file number.`);
			}
			mode = 'slice';
		}
	} else {
		throw new Error(INVALID_MR_URL);
	}
	const iid = iidIndex >= 0 ? parsePositiveDecimalInt(all[iidIndex]) : undefined;
	if (iid === undefined) throw new Error(INVALID_MR_URL);
	// info 短形 mr://<iid>/diff…（iid 即首段）
	if (iidIndex === 0) return { iid, mode, ...(index !== undefined ? { index } : {}) };
	const segments = all.slice(1, iidIndex);
	if (
		!GITLAB_HOST_PATTERN.test(host) ||
		segments.length < 2 ||
		!segments.every((segment) => GITLAB_PATH_SEGMENT_PATTERN.test(segment))
	) {
		throw new Error(INVALID_MR_URL);
	}
	return { project: `${host.toLowerCase()}/${segments.join('/')}`, iid, mode, ...(index !== undefined ? { index } : {}) };
}

/**
 * 由 git origin 解析默认 GitLab 项目引用；非 GitLab remote 报错。
 * @param cwd 会话工作区根
 * @param signal 中止信号
 * @returns 项目引用（<host>/<namespace…>/<project>）
 */
async function resolveDefaultGitlabProject(cwd: string, signal?: AbortSignal): Promise<string> {
	const ref = await resolveDefaultRepo(cwd, signal);
	const host = ref.split('/')[0] ?? '';
	if (!host.includes('.')) {
		throw new Error(`git origin '${ref}' does not name a GitLab host`);
	}
	return ref;
}

/**
 * mr:// 协议 handler。
 */
export class IdeMrUrlHandler implements ProtocolHandler {
	readonly scheme = 'mr';
	readonly spec: SchemeSpec = { backing: 'remote', selectors: 'lines', immutable: true };

	/** CLI 数据源（glab；测试注入替身） */
	readonly #cli: ForgeCli;

	/** 缓存门面（测试注入替身；默认进程级 SQLite 缓存） */
	readonly #cache: ForgeCacheApi;

	/**
	 * @param cli CLI 注入（缺省 glab）
	 * @param cache 缓存门面注入（缺省进程级）
	 */
	constructor(cli: ForgeCli = glabCli, cache: ForgeCacheApi = defaultForgeCache) {
		this.#cli = cli;
		this.#cache = cache;
	}

	/** 文档面：glab 在 PATH 时广告 */
	promptDoc(): string | undefined {
		return this.#cli.available() ? MR_PROMPT_DOC : undefined;
	}

	/** 长尾语法：完整 host/project 路径、diff 子路径与受信校验（按需文档 help://read/urls） */
	promptReference(): string | undefined {
		return this.#cli.available() ? MR_REFERENCE_DOC : undefined;
	}

	/**
	 * 解析 MR diff 家族资源（缓存键含 host/project/iid）。
	 * @param url 已解析 URL
	 * @param context 调用上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		if (context?.signal?.aborted) throw new Error('aborted');
		if (!this.#cli.available()) {
			throw new Error(
				'glab CLI not found on PATH; mr:// requires the GitLab CLI (https://gitlab.com/gitlab-org/cli). Install it or add it to PATH.',
			);
		}
		const parsed = parseMrUrl(url);
		try {
			const cwd = resolveCwd(context);
			let project = parsed.project;
			if (!project) {
				try {
					project = await resolveDefaultGitlabProject(cwd, context?.signal);
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					throw new Error(
						`mr://${parsed.iid}/diff could not resolve a default GitLab project from the current session: ${message}\nUse mr://<host>/<group>/<project>/${parsed.iid}/diff.`,
					);
				}
			}
			// info 凭据门：环境令牌只允许发往受信 host（校验失败即拒绝抓取）
			await assertGitlabHostTrustedForEnvToken(project.split('/')[0] ?? '', cwd, {
				...(context?.signal ? { signal: context.signal } : {}),
			});
			// info 记录是否走了无 --raw 回退（仅实时抓取时为 true）
			let rawFallback = false;
			const lookup = await this.#cache.getOrFetchView<ForgeDiffFile[]>({
				repo: project,
				kind: 'mr-diff',
				number: parsed.iid,
				includeComments: false,
				persist: 'caller',
				fetchFresh: async (fetchContext?: ForgeCacheFetchContext) => {
					const baseArgs = ['mr', 'diff', String(parsed.iid), '--repo', project];
					let unified: string;
					try {
						// info --raw 才能拿到单份 unified diff；老版本 glab 不认识该 flag
						unified = await this.#cli.run([...baseArgs, '--raw', '--no-color'], {
							cwd,
							...(context?.signal ? { signal: context.signal } : {}),
						});
					} catch (error) {
						const message = error instanceof Error ? error.message : String(error);
						if (!message.includes('--raw')) throw error;
						// info 回退无 --raw 抓取并提示升级（否则 diff 可能混入多余版本头）
						unified = await this.#cli.run([...baseArgs, '--no-color'], {
							cwd,
							...(context?.signal ? { signal: context.signal } : {}),
						});
						rawFallback = true;
					}
					// info 解析与缓存写回交给 diff worker（大 diff 不占主线程）；上下文缺失时仅解析
					const ctx = fetchContext;
					const cacheTarget =
						ctx?.enabled && ctx.authKey && ctx.dbPath
							? {
									dbPath: ctx.dbPath,
									authKey: ctx.authKey,
									repo: project,
									kind: 'mr-diff',
									number: parsed.iid,
									includeComments: false,
									fetchedAt: ctx.now,
								}
							: undefined;
					const parsedDiff = await parseAndPersistForgeDiff({
						source: { kind: 'text', text: unified },
						...(cacheTarget ? { cacheWrite: cacheTarget } : {}),
						inlinePersist: (payloadJson, rendered) => {
							const authKey = ctx?.authKey;
							if (!ctx?.enabled || !authKey) return false;
							return writeCachedRowSerialized({
								authKey,
								repo: project,
								kind: 'mr-diff',
								number: parsed.iid,
								includeComments: false,
								fetchedAt: ctx.now,
								payloadJson,
								rendered,
							});
						},
					});
					return { rendered: parsedDiff.rendered, payload: parsedDiff.files };
				},
			});
			// info 直接复用缓存行的文件切片，避免每次请求重复解析整份 diff
			const resource = renderDiffFamilyResource(
				url,
				parsed.mode,
				parsed.index,
				{ files: lookup.payload, lines: lookup.rendered.split('\n') },
				{
					baseUrl: `mr://${project}/${parsed.iid}`,
					heading: `Merge Request Diff: ${project}!${parsed.iid}`,
					noun: 'MR',
				},
			);
			const freshness = formatFreshnessNote(lookup.status, lookup.fetchedAt);
			const notes = [...(resource.notes ?? []), freshness];
			if (rawFallback) {
				notes.push(`glab is too old for 'mr diff --raw'; fell back to plain output for ${project} — upgrade glab for exact per-file parsing.`);
			}
			return { ...resource, notes };
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (message.startsWith('mr://')) throw error;
			throw new Error(`mr:// diff resolution failed: ${message}`);
		}
	}

	/**
	 * 补全候选：默认 GitLab 项目引用。
	 * @param _query 未用查询
	 * @param context 调用上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<UrlCompletion[]> {
		if (!this.#cli.available()) return [];
		try {
			const project = await resolveDefaultGitlabProject(resolveCwd(context), context?.signal);
			return [{ value: project, label: project, description: 'Default GitLab project (git origin)' }];
		} catch {
			return [];
		}
	}
}
