import type { DirEntry } from '../explorer/types';
import type { YunaFolder } from './workspaceFolders';
import {
	MENTION_EFFORTS,
	MENTION_SPEEDS,
	parseMentionModifier,
	withMentionModifiers,
	type MentionEffort,
	type MentionSpeed,
} from './modelMentionModifiers';

export type AtMenuIcon =
	| 'branch'
	| 'browser'
	| 'folder'
	| 'chat'
	| 'file'
	| 'book'
	| 'computer'
	| 'model';

/** 文件树行元数据（根 / 目录 / 文件；与扁平搜索 ws: 结果区分） */
export type AtFileNode = {
	/** 行类型 */
	kind: 'root' | 'dir' | 'file';
	/** 归属根键（主项目 main / 参考项目） */
	rootKey: string;
	/** 相对路径；根目录为空字符串 */
	rel: string;
	/** chip 展示名（根/文件夹用） */
	label?: string;
	/** 项目展示名（文件树面包屑/父级返回用） */
	rootName?: string;
};

export type AtMenuItem = {
	id: string;
	label: string;
	subtitle?: string;
	insertText: string;
	icon: AtMenuIcon;
	/** 行尾展开箭头（知识库行 → 进入该库文档列表） */
	submenu?: boolean;
	/** 分类徽标（模型与角色分类行尾标注；缺省无） */
	category?: 'model' | 'role';
	/** 文件树行元数据（根/目录/文件；缺省为普通项） */
	fileNode?: AtFileNode;
	/** 行是否禁用（目录不可达等） */
	disabled?: boolean;
	/** 模型提及后缀补全行携带的修饰（选中时写入 chip 与 wire） */
	modelModifiers?: { effort?: MentionEffort; speed?: MentionSpeed };
};

/** 静态提及定义（视觉 tag 与 wire token 的唯一来源：Branch/Browser/Files/电脑操作） */
export const STATIC_MENTION_DEFS = {
	branch: { token: '@Branch', label: 'Branch' },
	browser: { token: '@Browser', label: 'Browser' },
	files: { token: '@Files', label: 'Files & Folders' },
	computer: { token: '@电脑操作', label: '电脑操作' },
} as const;

/** 光标是否在 `@查询词` 片段内（从光标向前找最近的 @，中间无空白） */
export function getAtMentionRange(value: string, caret: number): { start: number; query: string } | null {
	if (caret <= 0) {
		return null;
	}
	const slice = value.slice(0, caret);
	/* ASCII @ 与全角 ＠（部分输入法） */
	const match = slice.match(/(?:@|\uFF03)([^\s@\n\uFF03]*)$/);
	if (!match || match.index === undefined) {
		return null;
	}
	return { start: match.index, query: match[1] ?? '' };
}

function norm(s: string): string {
	return s.toLowerCase().trim();
}

/** @ 菜单所处层级：static=顶层静态列表 / bases=知识库列表 / items=某库文档列表 / models=模型子视图 / browser-pages=内置浏览器页面 / file-* 文件树 */
export type AtMenuViewLevel =
	| 'static'
	| 'bases'
	| 'items'
	| 'models'
	| 'browser-pages'
	| 'file-roots'
	| 'file-dir'
	| 'file-search';

/** @ 菜单左右方向键导航决策 */
export type AtMenuArrowNav =
	/** 右键：Files & Folders → 进入文件树（多项目先项目列表，单项目直接根目录） */
	| { kind: 'enter-files' }
	/** 右键：知识库根项 → 进入知识库列表 */
	| { kind: 'enter-knowledge' }
	/** 右键：模型根项 → 进入模型子视图 */
	| { kind: 'enter-models' }
	/** 右键：Browser 根项 → 进入内置浏览器页面列表（无页面时 submenu 为假，不会返回该值） */
	| { kind: 'enter-browser' }
	/** 右键：知识库行 → 进入该库文档列表 */
	| { kind: 'enter-submenu'; item: AtMenuItem }
	/** 右键：项目根行 → 进入该项目根目录 */
	| { kind: 'enter-file-root'; item: AtMenuItem }
	/** 右键：目录行 → 进入子目录 */
	| { kind: 'enter-file-dir'; item: AtMenuItem }
	/** 左键：文件树返回上一级（目录父级 / 根回项目列表 / 项目列表回顶层 / 搜索回目录） */
	| { kind: 'file-back' }
	/** 左键：项目列表 → 顶层 */
	| { kind: 'exit-files' }
	/** 左键：返回上一级（items → bases / bases → static / models → static） */
	| { kind: 'back'; to: 'bases' | 'static' }
	/** 无层级可动：不吞键（放行给输入框光标移动） */
	| { kind: 'none' };

/**
 * @ 菜单左右方向键导航决策（纯函数）：
 * 右键只对可下钻项生效（知识库根项 / 库行），左键逐级返回，顶层不吞键；
 * 回车选择语义不受影响（本函数不处理 Enter）。
 */
export function resolveAtMenuArrowNav(opts: {
	key: string;
	view: AtMenuViewLevel;
	item?: AtMenuItem;
}): AtMenuArrowNav {
	if (opts.key === 'ArrowRight') {
		if (opts.view === 'static' && opts.item?.id === 'files') {
			return { kind: 'enter-files' };
		}
		if (opts.view === 'static' && opts.item?.id === 'knowledge') {
			return { kind: 'enter-knowledge' };
		}
		if (opts.view === 'static' && opts.item?.id === 'models') {
			return { kind: 'enter-models' };
		}
		// info 内置浏览器已打开页面时才允许右键进入页面列表（无页面不吞键）
		if (opts.view === 'static' && opts.item?.id === 'browser' && opts.item.submenu) {
			return { kind: 'enter-browser' };
		}
		if (opts.view === 'bases' && opts.item?.id.startsWith('kb:')) {
			return { kind: 'enter-submenu', item: opts.item };
		}
		if (
			opts.view === 'file-roots' &&
			opts.item?.fileNode?.kind === 'root' &&
			opts.item.submenu &&
			!opts.item.disabled
		) {
			return { kind: 'enter-file-root', item: opts.item };
		}
		if (
			opts.view === 'file-dir' &&
			opts.item?.fileNode?.kind === 'dir' &&
			opts.item.submenu &&
			!opts.item.disabled
		) {
			return { kind: 'enter-file-dir', item: opts.item };
		}
		return { kind: 'none' };
	}
	if (opts.key === 'ArrowLeft') {
		// info 内置浏览器页面列表左键返回顶层静态列表
		if (opts.view === 'browser-pages') {
			return { kind: 'back', to: 'static' };
		}
		if (opts.view === 'file-dir' || opts.view === 'file-search') {
			return { kind: 'file-back' };
		}
		if (opts.view === 'file-roots') {
			return { kind: 'exit-files' };
		}
		if (opts.view === 'items') {
			return { kind: 'back', to: 'bases' };
		}
		if (opts.view === 'models' || opts.view === 'bases') {
			return { kind: 'back', to: 'static' };
		}
		return { kind: 'none' };
	}
	return { kind: 'none' };
}

export function filterAtMenuItems(items: AtMenuItem[], query: string): AtMenuItem[] {
	const q = norm(query);
	if (!q) {
		return items;
	}
	return items.filter((it) => {
		const hay = norm(`${it.label} ${it.subtitle ?? ''} ${it.insertText}`);
		return hay.includes(q);
	});
}

/** 非文件类 @ 项（Branch、Browser 等）；modelMenuSource 存在时提供「模型」下钻入口行 */
export function buildStaticAtMenuItems(opts: {
	currentThreadTitle: string;
	workspaceOpen: boolean;
	/** 电脑操作开关（开启时才提供该提及项） */
	computerEnabled: boolean;
	/** 外置浏览器引擎开关（开启时 Browser 项副标题切为外置语义） */
	browserExternal: boolean;
	/** 内置浏览器已打开页面数（undefined=未加载；0=确定未打开，隐藏下钻箭头） */
	browserPagesCount?: number;
	/** 模型与角色补全数据源（存在时顶层展示「模型」入口行） */
	modelMenuSource?: ModelAtMenuSource;
}): AtMenuItem[] {
	// info 内置浏览器页面数：加载完成且大于 0 才允许下钻切换页面
	const browserHasPages = opts.browserPagesCount !== undefined && opts.browserPagesCount > 0;
	const items: AtMenuItem[] = [
		{
			id: 'branch',
			label: STATIC_MENTION_DEFS.branch.label,
			subtitle: '使用当前分支 diff 作为上下文',
			insertText: STATIC_MENTION_DEFS.branch.token,
			icon: 'branch',
		},
		{
			id: 'browser',
			label: STATIC_MENTION_DEFS.browser.label,
			// info 外置引擎下不再引用内置浏览器页面，副标题改为外置操作语义
			subtitle: opts.browserExternal
				? '使用外置浏览器执行网页操作'
				: opts.browserPagesCount === 0
					? '内置浏览器未打开页面'
					: '引用内置浏览器当前页面',
			insertText: STATIC_MENTION_DEFS.browser.token,
			icon: 'browser',
			// info 内置引擎且已打开页面时展示下钻箭头（右键进入页面列表）
			submenu: opts.browserExternal ? false : browserHasPages,
		},
		{
			id: 'files',
			label: STATIC_MENTION_DEFS.files.label,
			subtitle: opts.workspaceOpen ? '引用工作区路径' : '请先打开工作区',
			insertText: STATIC_MENTION_DEFS.files.token,
			icon: 'folder',
			submenu: opts.workspaceOpen,
		},
		{
			id: 'knowledge',
			label: '知识库',
			subtitle: '引用知识库（整库检索或指定文档）',
			insertText: '@知识库',
			icon: 'book',
			submenu: true,
		},
	];

	// info 模型入口行（下钻子视图）：存在数据源且至少有一个候选时展示
	if (opts.modelMenuSource && hasModelMentionCandidates(opts.modelMenuSource)) {
		items.push({
			id: 'models',
			label: '模型',
			subtitle: '选择模型或辅助角色加入对话',
			insertText: '@model',
			icon: 'model',
			submenu: true,
		});
	}

	items.push({
		id: 'past-chats',
		label: 'Past Chats',
		subtitle: '引用最近会话标题作为上下文',
		insertText: '@PastChats',
		icon: 'chat',
	});

	if (opts.computerEnabled) {
		items.push({
			id: 'computer',
			label: STATIC_MENTION_DEFS.computer.label,
			subtitle: '控制本机桌面（截屏 / 鼠标 / 键盘）',
			insertText: STATIC_MENTION_DEFS.computer.token,
			icon: 'computer',
		});
	}

	if (opts.currentThreadTitle.trim()) {
		const t = opts.currentThreadTitle.trim();
		items.push({
			id: 'current-thread',
			label: t.length > 36 ? `${t.slice(0, 36)}…` : t,
			subtitle: '当前会话标题',
			insertText: `@Chat:${t.slice(0, 48)}`,
			icon: 'chat',
		});
	}

	return items;
}

/** 计算父级相对路径（根返回空串） */
export function parentDirRel(rel: string): string {
	const parts = rel.split('/').filter(Boolean);
	parts.pop();
	return parts.join('/');
}

/** 文件树项目根行（主项目优先，参考项目随后；不可达根置灰） */
export function buildFileRootMenuItems(folders: readonly YunaFolder[]): AtMenuItem[] {
	return folders.map((folder) => {
		const reachable = folder.exists !== false;
		return {
			id: `wsroot:${folder.rootKey}`,
			label: folder.name,
			subtitle: reachable
				? `${folder.kind === 'main' ? '主项目' : '参考项目'} · ${folder.absPath}`
				: '目录不可达',
			insertText: `@${folder.name}`,
			icon: 'folder',
			submenu: reachable,
			disabled: !reachable,
			fileNode: {
				kind: 'root',
				rootKey: folder.rootKey,
				rel: '',
				label: folder.name,
				rootName: folder.name,
			},
		};
	});
}

/** 文件树目录行（当前文件夹引用 + 上级 + 目录/文件 + 截断提示） */
export function buildFileDirMenuItems(input: {
	/** 归属根键 */
	rootKey: string;
	/** 项目展示名 */
	rootName: string;
	/** 当前相对路径（根为空串） */
	rel: string;
	/** 当前目录条目（主进程已按目录优先排序） */
	entries: readonly DirEntry[];
	/** 是否被截断 */
	truncated?: boolean;
	/** 截断前总数 */
	total?: number;
}): AtMenuItem[] {
	const { rootKey, rootName, rel, entries } = input;
	const currentName = rel ? rel.split('/').pop() ?? rootName : rootName;
	const items: AtMenuItem[] = [
		{
			id: 'wsdirref',
			label: '引用当前文件夹',
			subtitle: rel || rootName,
			insertText: `@${currentName}`,
			icon: 'folder',
			fileNode: { kind: 'dir', rootKey, rel, label: currentName, rootName },
		},
	];
	if (rel) {
		const parentRel = parentDirRel(rel);
		items.push({
			id: 'wsdirup',
			label: '..',
			subtitle: '上级目录',
			insertText: '@..',
			icon: 'folder',
			fileNode: {
				kind: 'dir',
				rootKey,
				rel: parentRel,
				label: parentRel ? parentRel.split('/').pop() ?? rootName : rootName,
				rootName,
			},
		});
	}
	for (const entry of entries) {
		if (entry.isDirectory) {
			items.push({
				id: `wsdir:${rootKey}:${entry.rel}`,
				label: entry.name,
				subtitle: entry.rel,
				insertText: `@${entry.rel}`,
				icon: 'folder',
				submenu: true,
				fileNode: { kind: 'dir', rootKey, rel: entry.rel, label: entry.name, rootName },
			});
		} else {
			items.push({
				id: `wsfile:${rootKey}:${entry.rel}`,
				label: entry.name,
				subtitle: entry.rel,
				insertText: `@${entry.rel}`,
				icon: 'file',
				fileNode: { kind: 'file', rootKey, rel: entry.rel, rootName },
			});
		}
	}
	if (input.truncated) {
		items.push({
			id: 'wsdir-truncated',
			label: `仅显示前 ${entries.length} 项（共 ${input.total ?? entries.length} 项）`,
			subtitle: '请输入关键词筛选',
			insertText: '@',
			icon: 'file',
			disabled: true,
		});
	}
	return items;
}

/**
 * 从工作区文件列表中按 @ 后关键词筛选，生成菜单项（id 前缀 `ws:`）。
 * Git 变更文件略微提前排序。
 */
export function workspacePathsToMenuItems(
	paths: string[],
	query: string,
	gitChangedPaths: string[],
	limit = 60
): AtMenuItem[] {
	const normPath = (p: string) => p.replace(/\\/g, '/');
	const gitSet = new Set(gitChangedPaths.map(normPath));
	const q = query.trim().toLowerCase();

	type Scored = { path: string; score: number };
	const scored: Scored[] = [];

	if (!q) {
		for (const p of paths) {
			const slash = normPath(p);
			scored.push({ path: slash, score: gitSet.has(slash) ? 0 : 2 });
		}
		scored.sort((a, b) => {
			if (a.score !== b.score) {
				return a.score - b.score;
			}
			return a.path.localeCompare(b.path, undefined, { sensitivity: 'base' });
		});
	} else {
		for (const p of paths) {
			const slash = normPath(p);
			const pl = slash.toLowerCase();
			const base = (slash.split('/').pop() || slash).toLowerCase();
			if (!pl.includes(q) && !base.includes(q)) {
				continue;
			}
			let score = 20;
			if (base === q) {
				score = 0;
			} else if (base.startsWith(q)) {
				score = 2;
			} else if (base.includes(q)) {
				score = 5;
			} else if (pl.includes(q)) {
				score = 10;
			}
			if (gitSet.has(slash)) {
				score -= 1;
			}
			scored.push({ path: slash, score });
		}
		scored.sort((a, b) => {
			if (a.score !== b.score) {
				return a.score - b.score;
			}
			const ab = (a.path.split('/').pop() || a.path).toLowerCase();
			const bb = (b.path.split('/').pop() || b.path).toLowerCase();
			const c = ab.localeCompare(bb);
			if (c !== 0) {
				return c;
			}
			return a.path.localeCompare(b.path);
		});
	}

	return scored.slice(0, limit).map(({ path: slash }) => {
		const base = slash.split('/').pop() || slash;
		return {
			id: `ws:${slash}`,
			label: base,
			subtitle: slash,
			insertText: `@${slash}`,
			icon: 'file' as const,
		};
	});
}

/** 发送给模型的用户消息：文件引用行 + 正文（与 chip 组合一致，便于再编辑时解析） */
export function formatMessageWithWorkspaceFileRefs(relativePaths: string[], body: string): string {
	const head = relativePaths.map((p) => `@${p}`).join(' ');
	const b = body.trim();
	if (!head) {
		return b;
	}
	if (!b) {
		return head;
	}
	return `${head}\n\n${b}`;
}

/** 与 composerSegments 内联 wire 格式一致：文件 token 与紧随正文之间的 ZWNJ（非空白，不能仅靠 \s+ 分词） */
const INLINE_FILE_REF_BOUNDARY = '\u200c';

/**
 * 从已发送消息还原「文件 chip + 正文」：首行为仅由空格分隔的 `@相对路径` token 时解析。
 */
export function parseLeadingWorkspaceRefs(text: string): { refs: string[]; body: string } {
	const raw = text.replace(/^\uFEFF/, '');
	const lead = raw.match(/^\s*/)?.[0].length ?? 0;
	const trimmed = raw.slice(lead);
	if (!trimmed.startsWith('@')) {
		return { refs: [], body: text };
	}
	const nl = trimmed.indexOf('\n');
	const firstLineFull = nl === -1 ? trimmed : trimmed.slice(0, nl);
	const restAfterFirstLine = nl === -1 ? '' : trimmed.slice(nl + 1);

	const z = firstLineFull.indexOf(INLINE_FILE_REF_BOUNDARY);
	let refLine: string;
	let afterBoundary: string;
	if (z >= 0) {
		refLine = firstLineFull.slice(0, z).trim();
		afterBoundary = firstLineFull.slice(z + INLINE_FILE_REF_BOUNDARY.length);
	} else {
		refLine = firstLineFull.trim();
		afterBoundary = '';
	}

	const tokens = refLine.split(/\s+/).filter(Boolean);
	if (!tokens.length || !tokens.every((t) => t.startsWith('@') && t.length > 1)) {
		return { refs: [], body: text };
	}
	const refs = tokens.map((t) => t.slice(1));
	let body = afterBoundary.replace(/^\n+/, '');
	if (restAfterFirstLine) {
		const tail = restAfterFirstLine.replace(/^\n+/, '');
		body = body ? `${body}\n${tail}` : tail;
	}
	body = body.replace(/^\n+/, '');
	return { refs, body };
}

/** 知识库（整库）行 → @ 菜单项（id 前缀 `kb:`） */
export function knowledgeBasesToMenuItems(
	bases: Array<{ id: number; name: string; description?: string | null }>
): AtMenuItem[] {
	return bases.map((b) => ({
		id: `kb:${b.id}`,
		label: b.name,
		subtitle: b.description || `知识库 #${b.id}`,
		insertText: `@${b.name}`,
		icon: 'book' as const,
		submenu: true,
	}));
}

/** 知识库文档行 → @ 菜单项（id 前缀 `kbi:`） */
export function knowledgeItemsToMenuItems(
	items: Array<{ id: string; name: string; path?: string }>
): AtMenuItem[] {
	return items.map((it) => ({
		id: `kbi:${it.id}`,
		label: it.name,
		subtitle: it.path || undefined,
		insertText: `@${it.name}`,
		icon: 'file' as const,
	}));
}

/** 可提及模型条目最小形状（与设置快照 models.entries 结构兼容） */
export type ModelMentionCandidate = {
	/** 模型条目 id（提及选择器） */
	id: string;
	/** 展示名（缺省回退条目 id） */
	displayName?: string;
	/** 该模型可用速度（缺省表示未知，按全部可用来补全） */
	supportedSpeeds?: readonly MentionSpeed[];
	/** 该模型可用思考档位（缺省表示未知） */
	supportedEfforts?: readonly MentionEffort[];
};

/** 辅助角色模型配置最小形状（key 为角色名，value 为模型条目 id；空/缺省=未配置） */
export type RoleModelAssignments = Record<string, string | undefined>;

/** 模型与角色补全数据源（两路合并入口） */
export type ModelAtMenuSource = {
	/** 模型条目清单（设置快照 models.entries） */
	models: readonly ModelMentionCandidate[];
	/** 辅助角色模型分配（roleModels：title/memory/summary/commit/advisor/judge 等） */
	roleModels: RoleModelAssignments;
};

/** 模型提及后缀补全上下文：命中的模型、基础选择器、当前输入段与已固定修饰 */
export interface ModelMentionSuffixQuery {
	/** 命中的模型条目 */
	model: ModelMentionCandidate;
	/** 基础选择器（条目 id） */
	base: string;
	/** 当前正在输入的修饰段（空前缀表示列出全部） */
	typed: string;
	/** 已固定的 effort / speed */
	fixed: { effort?: MentionEffort; speed?: MentionSpeed };
	/** 最近一个固定修饰的种类（决定下一步补全 effort 还是 speed） */
	fixedKind?: 'effort' | 'speed';
}

/**
 * 解析 `model:<selector>[:<effort|speed>...][:<typed>]` 查询。
 * 仅当选择器命中已知模型且其后紧跟冒号后缀时返回上下文，用于行内后缀补全。
 */
export function resolveModelMentionSuffixQuery(
	query: string,
	models: readonly ModelMentionCandidate[]
): ModelMentionSuffixQuery | null {
	const prefix = 'model:';
	if (!query.startsWith(prefix)) {
		return null;
	}
	const rest = query.slice(prefix.length);
	let best: ModelMentionCandidate | undefined;
	for (const candidate of models) {
		const id = candidate.id.trim();
		if (!id || !rest.startsWith(`${id}:`)) {
			continue;
		}
		if (!best || id.length > best.id.trim().length) {
			best = candidate;
		}
	}
	if (!best) {
		return null;
	}
	const base = best.id.trim();
	const tail = rest.slice(base.length + 1);
	const parts = tail.split(':');
	const typed = parts.pop() ?? '';
	const fixed: { effort?: MentionEffort; speed?: MentionSpeed } = {};
	let fixedKind: 'effort' | 'speed' | undefined;
	for (const segment of parts) {
		const modifier = parseMentionModifier(segment);
		if (!modifier) {
			// info 非法已固定段：放弃补全，保持字面
			return null;
		}
		if (modifier.kind === 'effort') {
			fixed.effort = modifier.effort;
			fixedKind = 'effort';
		} else {
			fixed.speed = modifier.speed;
			fixedKind = 'speed';
		}
	}
	return {
		model: best,
		base,
		typed,
		fixed,
		...(fixedKind ? { fixedKind } : {}),
	};
}

/** 模型是否支持某速度（缺省能力视为支持） */
function modelSupportsSpeed(model: ModelMentionCandidate, speed: MentionSpeed): boolean {
	return !model.supportedSpeeds || model.supportedSpeeds.includes(speed);
}

/** 模型是否支持某思考档位（缺省能力视为支持） */
function modelSupportsEffort(model: ModelMentionCandidate, effort: MentionEffort): boolean {
	return !model.supportedEfforts || model.supportedEfforts.includes(effort);
}

/**
 * 生成模型提及后缀补全行：先思考档位、再速度（两种顺序），
 * 已固定一类时只补另一类；模型声明不支持的速度不出行。
 */
export function buildModelSuffixMenuItems(query: ModelMentionSuffixQuery): AtMenuItem[] {
	const { model, base, typed, fixed, fixedKind } = query;
	const displayName = model.displayName?.trim() || base;
	const items: AtMenuItem[] = [];
	const push = (keyword: string, modifiers: { effort?: MentionEffort; speed?: MentionSpeed }) => {
		if (!keyword.startsWith(typed)) {
			return;
		}
		const canonical = withMentionModifiers(base, modifiers);
		items.push({
			id: `modelsuffix:${canonical}`,
			label: `${displayName} · ${keyword}`,
			subtitle: `@model:${canonical}`,
			insertText: `@model:${canonical}`,
			icon: 'model',
			category: 'model',
			modelModifiers: modifiers,
		});
	};
	if (fixedKind !== 'effort') {
		for (const effort of MENTION_EFFORTS) {
			if (effort === 'auto') {
				continue;
			}
			if (!modelSupportsEffort(model, effort)) {
				continue;
			}
			push(effort, { effort, ...(fixed.speed ? { speed: fixed.speed } : {}) });
		}
	}
	if (fixedKind !== 'speed') {
		for (const speed of MENTION_SPEEDS) {
			if (!modelSupportsSpeed(model, speed)) {
				continue;
			}
			push(speed, { ...(fixed.effort ? { effort: fixed.effort } : {}), speed });
		}
	}
	return items;
}

/** 判定插入文本是否为模型提及标记（@model: 前缀；供选中分流与非模型 @ 不误判） */
export function isModelMentionInsertText(text: string): boolean {
	return text.startsWith('@model:');
}

/** 数据源是否至少含一个模型或角色候选（决定顶层是否展示「模型」入口行） */
export function hasModelMentionCandidates(source: ModelAtMenuSource): boolean {
	return source.models.some((m) => m.id.trim()) || Object.values(source.roleModels).some((s) => (s ?? '').trim());
}

/** 内置浏览器标签页摘要（getActiveTabInfo 回执的 tabs 行） */
export type BrowserTabSummary = {
	/** 标签页 id */
	id: string;
	/** 页面地址 */
	url: string;
	/** 页面标题 */
	title: string;
	/** 是否当前活动标签页 */
	isActive: boolean;
};

/** @Browser 回执归一化结果 */
export type BrowserTabInfo = {
	/** 当前活动页地址 */
	activeUrl: string;
	/** 当前活动页标题 */
	activeTitle: string;
	/** 全部已打开标签页 */
	tabs: BrowserTabSummary[];
};

/** 从主进程 getActiveTabInfo 回执提取活动页与标签列表（兼容新 activeTab/tabs 与旧 url/title 形状） */
export function parseBrowserTabInfo(raw: unknown): BrowserTabInfo {
	const empty: BrowserTabInfo = { activeUrl: '', activeTitle: '', tabs: [] };
	if (!raw || typeof raw !== 'object') {
		return empty;
	}
	const resp = raw as { tab?: unknown };
	const tab = resp.tab;
	if (!tab || typeof tab !== 'object') {
		return empty;
	}
	const record = tab as Record<string, unknown>;
	// info 新回执：tab.tabs 为标签摘要数组
	const tabsRaw = Array.isArray(record.tabs) ? record.tabs : [];
	const tabs: BrowserTabSummary[] = [];
	for (const entry of tabsRaw) {
		if (!entry || typeof entry !== 'object') {
			continue;
		}
		const row = entry as Record<string, unknown>;
		const id = typeof row.id === 'string' ? row.id : '';
		if (!id) {
			continue;
		}
		tabs.push({
			id,
			url: typeof row.url === 'string' ? row.url : '',
			title: typeof row.title === 'string' ? row.title : '',
			isActive: row.isActive === true,
		});
	}
	// info 活动页优先取 tab.activeTab（新形状），回退旧版顶层 url/title，再回退 tabs 中的活动行
	const activeTab =
		record.activeTab && typeof record.activeTab === 'object'
			? (record.activeTab as Record<string, unknown>)
			: null;
	const activeRow = tabs.find((item) => item.isActive);
	const activeUrl =
		typeof activeTab?.url === 'string'
			? activeTab.url
			: typeof record.url === 'string'
				? record.url
				: (activeRow?.url ?? '');
	const activeTitle =
		typeof activeTab?.title === 'string'
			? activeTab.title
			: typeof record.title === 'string'
				? record.title
				: (activeRow?.title ?? '');
	return { activeUrl, activeTitle, tabs };
}

/** 内置浏览器页面行 → @ 菜单项（id 前缀 browsertab:，插入统一为 @Browser） */
export function buildBrowserTabMenuItems(tabs: readonly BrowserTabSummary[]): AtMenuItem[] {
	return tabs.map((tab) => {
		const url = tab.url.trim();
		const title = tab.title.trim();
		const label = title || url || '未命名页面';
		// info 当前活动页在副标题追加标记，便于键盘选择时区分
		const subtitle = `${url || 'about:blank'}${tab.isActive ? ' · 当前页面' : ''}`;
		return {
			id: `browsertab:${tab.id}`,
			label,
			subtitle,
			insertText: STATIC_MENTION_DEFS.browser.token,
			icon: 'browser' as const,
		};
	});
}

/**
 * 模型与角色 @ 菜单项构建（AH4）：
 * 模型条目 + 辅助角色两路合并为 @model:<selector> 标记项；
 * 选择器去重（模型优先，角色指向已出现模型时跳过）；空数据源返回空数组。
 */
export function buildModelAtMenuItems(source: ModelAtMenuSource): AtMenuItem[] {
	const items: AtMenuItem[] = [];
	const seenSelectors = new Set<string>();
	for (const model of source.models) {
		const id = model.id.trim();
		if (!id || seenSelectors.has(id)) {
			continue;
		}
		seenSelectors.add(id);
		items.push({
			id: `model:${id}`,
			label: model.displayName?.trim() || id,
			subtitle: `@model:${id}`,
			insertText: `@model:${id}`,
			icon: 'model',
			category: 'model',
		});
	}
	for (const [role, selector] of Object.entries(source.roleModels)) {
		const target = (selector ?? '').trim();
		if (!target || seenSelectors.has(target)) {
			continue;
		}
		seenSelectors.add(target);
		items.push({
			id: `role:${role}`,
			label: role,
			subtitle: `@model:${target}`,
			insertText: `@model:${target}`,
			icon: 'model',
			category: 'role',
		});
	}
	return items;
}
