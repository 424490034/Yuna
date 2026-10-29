/**
 * gitRpcReadActions — SCM 读操作 action 实现（showFile/logGraph/showCommit/commitDiff/blame）。
 * 由 gitRpc.ts 主 switch 在解析并探测 git 上下文后薄委托调用。
 */

import { isBinaryDiffChunk, wsRelToRepoRel } from './gitCore';
import { runGit } from './gitRunCore';
import type { IdeGitRpcResp } from './gitRpc';

/** action 执行上下文（与 gitRpcWriteActions 一致） */
export interface GitActionContext {
	/** 工作区根（可能是仓库子目录） */
	cwd: string;
	/** 仓库顶层目录 */
	topLevel: string;
}

type Args = unknown[];

/** 读取动作入参（args 元组按位解构） */
function argAt(args: Args, index: number): unknown {
	return Array.isArray(args) ? args[index] : undefined;
}

/** 将未知值收窄为字符串（非法回退空串） */
function asString(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

/** 工作区相对路径安全校验（与写操作模块同语义） */
function assertSafeRel(rel: string): string {
	const n = rel.trim().replace(/\\/g, '/');
	if (!n || n.startsWith('-') || n.includes('..')) {
		throw new Error('Invalid path');
	}
	return n;
}

/**
 * ref 安全校验：允许 HEAD、HEAD^/~ 修饰、40 位 hash、分支/tag 名；
 * 拒绝空白/引号/选项注入（`-` 开头、`..` 区间等由分支名校验同款规则覆盖）
 */
export function assertSafeRef(ref: string): string {
	const n = ref.trim();
	if (!n || n.length > 260 || /[\s"'\\\n\r\0]/.test(n) || n.startsWith('-') || n.includes('..')) {
		throw new Error('Invalid ref');
	}
	return n;
}

/** 读取任意 ref 的文件内容（HEAD diff / 提交 diff 的 original 侧数据源） */
export async function showFile(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const ref = assertSafeRef(asString(argAt(args, 0)));
	const rel = assertSafeRel(asString(argAt(args, 1)));
	const repoRel = wsRelToRepoRel(rel, ctx.cwd, ctx.topLevel);
	const r = await runGit(ctx.cwd, ['show', `${ref}:${repoRel}`]);
	if (!r.ok) {
		return { ok: false, error: 'file-not-found', detail: r.stderr.slice(0, 300) };
	}
	// info 二进制粗检（NUL 字节）：二进制内容不回传文本（渲染层展示占位）
	const isBinary = r.stdout.slice(0, 8000).includes('\0') || isBinaryDiffChunk(r.stdout.slice(0, 4000));
	return {
		ok: true,
		content: isBinary ? '' : r.stdout,
		isBinary,
	};
}

/** Graph 提交挂载的引用（分支 / 远端分支 / 标签） */
export interface GraphCommitRef {
	/** 引用显示名（分支名 / 远端名 origin/x / 标签名） */
	name: string;
	/** 引用类型（决定徽章着色语义） */
	kind: 'branch' | 'remote' | 'tag';
}

/** Graph 提交变更统计（悬停信息展示文件数与增删行数） */
export interface GraphCommitStatistics {
	/** 变更文件数 */
	files: number;
	/** 新增行数 */
	insertions: number;
	/** 删除行数 */
	deletions: number;
}

/** Graph 提交节点（泳道计算输入） */
export interface GraphCommit {
	hash: string;
	parents: string[];
	author: string;
	/** 作者时间（unix 秒） */
	date: number;
	subject: string;
	/** 完整提交消息正文（悬停展示完整信息用；单行为 subject） */
	body: string;
	/** 挂载的 refs（分支/远端/标签，HEAD -> main 解析为 main 且 isHead=true） */
	refs: GraphCommitRef[];
	/** 是否当前 HEAD */
	isHead: boolean;
	/** 变更统计（合并提交无 diff 时缺省） */
	statistics?: GraphCommitStatistics;
}

/**
 * 提交统计行尾匹配（git --shortstat 尾行：N files changed, N insertions(+), N deletions(-)）。
 * info git 在统计行后恒输出结尾换行（JS 的 $ 仅匹配输入末尾），故显式容忍尾部 \r?\n 序列，
 * 否则永远匹配失败：body 残留统计行（复制提交信息带 diffstat）且 statistics 恒为空。
 */
const SHORTSTAT_RE = /(?:^|\n)[ \t]*(\d+)\s+files?\s+changed(?:,\s*(\d+)\s+insertions?\(\+\))?(?:,\s*(\d+)\s+deletions?\(-\))?[ \t]*(?:\r?\n)*$/;

/**
 * 解析 %D 引用列表为带类型的引用项。
 * 形如 "HEAD -> refs/heads/main, refs/remotes/origin/main, tag: refs/tags/v1"
 * → 分支 main（HEAD 指向）/ 远端 origin/main / 标签 v1。
 */
function parseGraphRefs(refsRaw: string): { refs: GraphCommitRef[]; isHead: boolean } {
	const refs: GraphCommitRef[] = [];
	let isHead = false;
	for (const raw of refsRaw.split(',').map((s) => s.trim()).filter(Boolean)) {
		// info "HEAD -> refs/heads/main" / "refs/remotes/origin/HEAD -> refs/remotes/origin/main"
		const arrow = /^(?:[^\s]+\s+)?HEAD\s+->\s+(.+)$/.exec(raw);
		let name = raw;
		if (arrow) {
			isHead = true;
			name = arrow[1]!.trim();
		}
		// info 标签前缀（git 以 "tag: " 标注）
		let kind: GraphCommitRef['kind'] = 'branch';
		if (name.startsWith('tag: ')) {
			kind = 'tag';
			name = name.slice('tag: '.length).trim();
		}
		if (name.startsWith('refs/heads/')) {
			kind = 'branch';
			name = name.slice('refs/heads/'.length);
		} else if (name.startsWith('refs/remotes/')) {
			kind = 'remote';
			name = name.slice('refs/remotes/'.length);
		} else if (name.startsWith('refs/tags/')) {
			kind = 'tag';
			name = name.slice('refs/tags/'.length);
		} else if (/^[^/]+\/[^/]+$/.test(name)) {
			// info 短名兜底：含斜杠且首段为远端名（refs 前缀缺失的旧版 git）
			kind = 'remote';
		}
		if (!name || name === 'HEAD') {
			continue;
		}
		refs.push({ name, kind });
	}
	return { refs, isHead };
}

/**
 * 解析 `git log --format=… --shortstat` 的 stdout 为提交节点列表。
 * 纯函数（输入整段 stdout）：\x1e 记录分隔 + \x1f 字段分隔，记录尾部 shortstat 剥离为 statistics。
 */
export function parseLogGraphStdout(stdout: string): GraphCommit[] {
	const commits: GraphCommit[] = [];
	for (const record of stdout.split('\x1e')) {
		const text = record.replace(/^\r?\n/, '');
		if (!text.trim()) {
			continue;
		}
		const [hash = '', parents = '', author = '', at = '', subject = '', refsRaw = '', bodyRaw = ''] = text.split('\x1f');
		if (!hash) {
			continue;
		}
		// info 统计行位于记录尾部：先剥离统计再还原正文（正文保留换行）
		const statMatch = SHORTSTAT_RE.exec(bodyRaw);
		const body = statMatch ? bodyRaw.slice(0, statMatch.index).replace(/\s+$/, '') : bodyRaw.trim();
		const statistics: GraphCommitStatistics | undefined = statMatch
			? {
					files: Number(statMatch[1] ?? 0),
					insertions: Number(statMatch[2] ?? 0),
					deletions: Number(statMatch[3] ?? 0),
				}
			: undefined;
		const { refs, isHead } = parseGraphRefs(refsRaw);
		commits.push({
			hash,
			parents: parents.split(' ').filter(Boolean),
			author,
			date: Number(at) || 0,
			subject,
			// %b 正文：去掉首尾空白行（git format 输出正文前的空行）
			body,
			refs,
			isHead,
			statistics,
		});
	}
	return commits;
}

/** 提交图分页（--topo-order 保证父先于子；泳道计算在前端纯函数完成） */
export async function logGraph(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const maxCount = typeof argAt(args, 0) === 'number' ? Math.max(1, argAt(args, 0) as number) : 200;
	const skip = typeof argAt(args, 1) === 'number' ? Math.max(0, argAt(args, 1) as number) : 0;
	// info 引用过滤（画布按分支/远端/标签过滤历史；为空则取当前 HEAD 历史）
	const refRaw = asString(argAt(args, 2)).trim();
	const ref = refRaw ? assertSafeRef(refRaw) : '';
	// \x1e 记录分隔 + \x1f 字段分隔：规避提交信息内换行/管道符干扰（%b 多行正文安全）
	const fmt = '%H%x1f%P%x1f%an%x1f%at%x1f%s%x1f%D%x1f%b';
	const r = await runGit(ctx.cwd, [
		'log',
		`--format=%x1e${fmt}`,
		'--topo-order',
		// info --decorate=full 输出完整引用路径（refs/heads|refs/remotes|refs/tags），据此区分引用类型
		'--decorate=full',
		// info --shortstat 在每条记录尾部追加变更统计（悬停信息展示文件数与增删行数）
		'--shortstat',
		`--max-count=${maxCount}`,
		`--skip=${skip}`,
		...(ref ? [ref] : []),
	]);
	if (!r.ok) {
		return { ok: false, error: 'git command failed', detail: r.stderr.slice(0, 300) };
	}
	return { ok: true, commits: parseLogGraphStdout(r.stdout) };
}

/** 上游差异提交（incoming/outgoing 轻量条目：仅 hash/作者/时间/主题） */
export interface RangeCommit {
	hash: string;
	subject: string;
	author: string;
	/** 作者时间（unix 秒） */
	date: number;
}

/**
 * 领先/落后提交列表：outgoing = 本地领先上游（@{u}..HEAD），incoming = 落后上游（HEAD..@{u}）。
 * 无上游时区间语法报错，两列表自然为空（前端结合 hasUpstream 判定是否展示）。
 */
export async function logRange(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const limit = typeof argAt(args, 0) === 'number' ? Math.max(1, argAt(args, 0) as number) : 50;
	const fmt = '%H%x1f%an%x1f%at%x1f%s';
	const readRange = async (range: string): Promise<RangeCommit[]> => {
		const r = await runGit(ctx.cwd, ['log', `--format=%x1e${fmt}`, `--max-count=${limit}`, range]);
		if (!r.ok) {
			return [];
		}
		const out: RangeCommit[] = [];
		for (const record of r.stdout.split('\x1e')) {
			const text = record.replace(/^\r?\n/, '');
			if (!text.trim()) {
				continue;
			}
			const [hash = '', author = '', at = '', subject = ''] = text.split('\x1f');
			if (!hash) {
				continue;
			}
			out.push({ hash, author, date: Number(at) || 0, subject });
		}
		return out;
	};
	const [incoming, outgoing] = await Promise.all([readRange('HEAD..@{u}'), readRange('@{u}..HEAD')]);
	return { ok: true, incoming, outgoing };
}

/** 指定提交的变更文件列表（name-status；首个提交用空树对比） */
export async function showCommit(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const hash = assertSafeRef(asString(argAt(args, 0)));
	// info --name-status 自身即为 diff 输出格式（不落 patch 内容），禁止叠加 -s（会连 name-status 一并抑制）
	// info %b 取完整消息正文；%x1e 显式隔开头部与文件列表（多行 body 不污染按行解析）
	const meta = await runGit(ctx.cwd, ['show', '--format=%H%x1f%an%x1f%at%x1f%s%x1f%b%x1e', '--name-status', hash]);
	if (!meta.ok) {
		return { ok: false, error: 'commit-not-found', detail: meta.stderr.slice(0, 300) };
	}
	const [headBlock = '', filesBlock = ''] = meta.stdout.split('\x1e');
	const [cHash = hash, author = '', at = '', subject = '', ...bodyParts] = headBlock.replace(/^\r?\n/, '').split('\x1f');
	const files = filesBlock
		.split(/\r?\n/)
		.filter(Boolean)
		.map((line) => {
			const [status = 'M', from = '', to = ''] = line.split('\t');
			return {
				status,
				rel: to || from,
				renamedFrom: status.startsWith('R') || status.startsWith('C') ? from : undefined,
			};
		});
	return {
		ok: true,
		commit: { hash: cHash, author, date: Number(at) || 0, subject, body: bodyParts.join('\x1f').trim() },
		files,
	};
}

/** 两个 ref 下单文件的 unified diff（提交详情的文件 diff 数据源） */
export async function commitDiff(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const hash = assertSafeRef(asString(argAt(args, 0)));
	const rel = assertSafeRel(asString(argAt(args, 1)));
	const repoRel = wsRelToRepoRel(rel, ctx.cwd, ctx.topLevel);
	// 首个提交无父提交：show 自身 diff 兜底
	const parent = await runGit(ctx.cwd, ['rev-parse', '--verify', `${hash}^`]);
	const r = parent.ok
		? await runGit(ctx.cwd, ['diff', `${hash}^`, hash, '--no-ext-diff', '--unified=3', '--', repoRel])
		: await runGit(ctx.cwd, ['show', '--format=', hash, '--no-ext-diff', '--unified=3', '--', repoRel]);
	if (!r.ok) {
		return { ok: false, error: 'git command failed', detail: r.stderr.slice(0, 300) };
	}
	const isBinary = isBinaryDiffChunk(r.stdout.slice(0, 4000));
	return { ok: true, diff: isBinary ? '' : r.stdout, isBinary };
}

/** blame 行条目（--line-porcelain 解析产物） */
export interface BlameLine {
	line: number;
	hash: string;
	author: string;
	/** 作者时间（unix 秒） */
	date: number;
	summary: string;
	content: string;
}

/** 行级 blame（--line-porcelain：每行一个 porcelain 块，content 行结束该块） */
export async function blame(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const rel = assertSafeRel(asString(argAt(args, 0)));
	const repoRel = wsRelToRepoRel(rel, ctx.cwd, ctx.topLevel);
	const r = await runGit(ctx.cwd, ['blame', '--line-porcelain', '--', repoRel]);
	if (!r.ok) {
		return { ok: false, error: 'git command failed', detail: r.stderr.slice(0, 300) };
	}
	const out: BlameLine[] = [];
	let cur: Partial<BlameLine> = {};
	let lineNo = 0;
	for (const raw of r.stdout.split('\n')) {
		const line = raw.replace(/\r$/, '');
		if (line.startsWith('\t')) {
			lineNo += 1;
			out.push({
				line: lineNo,
				hash: cur.hash ?? '',
				author: cur.author ?? '',
				date: cur.date ?? 0,
				summary: cur.summary ?? '',
				content: line.slice(1),
			});
			cur = {};
			continue;
		}
		if (line.startsWith('author ')) {
			cur.author = line.slice(7);
		} else if (line.startsWith('author-time ')) {
			cur.date = Math.floor(Number(line.slice(12)) / 1000) || 0;
		} else if (line.startsWith('summary ')) {
			cur.summary = line.slice(8);
		} else if (/^[0-9a-f]{40} \d+ \d+/.test(line)) {
			cur.hash = line.slice(0, 40);
		}
	}
	return { ok: true, lines: out };
}
