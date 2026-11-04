export type AtMenuIcon =
	| 'branch'
	| 'browser'
	| 'folder'
	| 'chat'
	| 'file'
	| 'book'
	| 'computer'
	| 'model';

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

/** @ 菜单所处层级：static=顶层静态列表 / bases=知识库列表 / items=某库文档列表 / models=模型子视图 */
export type AtMenuViewLevel = 'static' | 'bases' | 'items' | 'models';

/** @ 菜单左右方向键导航决策 */
export type AtMenuArrowNav =
	/** 右键：知识库根项 → 进入知识库列表 */
	| { kind: 'enter-knowledge' }
	/** 右键：模型根项 → 进入模型子视图 */
	| { kind: 'enter-models' }
	/** 右键：知识库行 → 进入该库文档列表 */
	| { kind: 'enter-submenu'; item: AtMenuItem }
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
		if (opts.view === 'static' && opts.item?.id === 'knowledge') {
			return { kind: 'enter-knowledge' };
		}
		if (opts.view === 'static' && opts.item?.id === 'models') {
			return { kind: 'enter-models' };
		}
		if (opts.view === 'bases' && opts.item?.id.startsWith('kb:')) {
			return { kind: 'enter-submenu', item: opts.item };
		}
		return { kind: 'none' };
	}
	if (opts.key === 'ArrowLeft') {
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
	/** 模型与角色补全数据源（存在时顶层展示「模型」入口行） */
	modelMenuSource?: ModelAtMenuSource;
}): AtMenuItem[] {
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
				: '引用内置浏览器当前页面',
			insertText: STATIC_MENTION_DEFS.browser.token,
			icon: 'browser',
		},
		{
			id: 'files',
			label: STATIC_MENTION_DEFS.files.label,
			subtitle: opts.workspaceOpen ? '引用工作区路径' : '请先打开工作区',
			insertText: STATIC_MENTION_DEFS.files.token,
			icon: 'folder',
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

/** 判定插入文本是否为模型提及标记（@model: 前缀；供选中分流与非模型 @ 不误判） */
export function isModelMentionInsertText(text: string): boolean {
	return text.startsWith('@model:');
}

/** 数据源是否至少含一个模型或角色候选（决定顶层是否展示「模型」入口行） */
export function hasModelMentionCandidates(source: ModelAtMenuSource): boolean {
	return source.models.some((m) => m.id.trim()) || Object.values(source.roleModels).some((s) => (s ?? '').trim());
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
