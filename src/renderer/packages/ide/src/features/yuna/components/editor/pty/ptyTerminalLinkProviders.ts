/**
 * ptyTerminalLinkProviders — 终端「本地文件链接」检测（VS Code 1:1 移植，纯逻辑无 React）。
 *
 * 上游参照（microsoft/vscode，src/vs/workbench/contrib/terminal/browser/links/）：
 * - terminalLocalLinkDetector.ts：本地路径正则族（winDrivePrefix / winPathPrefix /
 *   lineAndColumnLinkPatternVariants）、按平台分流 _isWindows、fs 存在性校验后才呈现链接；
 * - terminalLinkHelpers.ts：wrapped 逻辑行展开与 convertLinkRangeToBuffer
 *   （字符串下标 → 缓冲区 range 换算，含宽字符续体与 trim 边界）；
 * - terminalLinkManager.ts / terminalLink.ts：hover 修饰（下划线 + pointer）与激活链路，
 *   激活回调由装配方（usePtyTerminalEngine）注入；
 * - terminalWordLinkDetector.ts：词分隔符约束参考（裸词候选不臆断成链接）。
 *
 * 与上游的差异（渲染层数据源缺失，行为保持等价或保守化，均已在交付说明列出）：
 * - 无 Node path/os：相对路径按 cwd 拼接 + `.`/`..` 归一化（mini resolve）；
 *   `~/` 主目录展开数据缺失，路径原样交宿主（宿主侧可再展开）；
 * - fs 存在性校验由宿主注入 validatePath：注入后与上游一致（全部候选校验，
 *   null = 未知按有效处理，对齐上游「校验能力缺失时视为有效」）；
 *   未注入时为避免整屏裸词变链接（上游靠 fs 校验兜底），保守放行
 *   「绝对路径 / ~ 前缀 / 含路径分隔符 / 以 . 开头且带行列后缀」的候选；
 * - file:// URI 上游走 URI detector，本项目按约定并入本检测器解析出本地路径
 *   （WebLinksAddon 正则仅 http(s)，file:// 不会与之重叠）；
 * - hover tooltip 未实现（上游 hover 有 tooltip），仅保留 hover 下划线 + pointer 光标；
 * - UNC（\\\\server\\share）路径上游部分版本支持，本移植未纳入（盘符族不含），避免臆断。
 */

import type {
	IDisposable,
	ILink,
	ILinkProvider,
	Terminal as XTerm,
} from '@xterm/xterm';

/** 链接打开目标（VS Code 本地链接解析结果：路径 + 可选行列） */
export type PtyTerminalLinkTarget = {
	path: string;
	/** 1-based 行号（上游 line fragment 语义） */
	line?: number;
	/** 1-based 列号（上游 col fragment 语义） */
	col?: number;
};

/** 路径存在性校验（宿主注入 fs 能力）：true=存在 / false=不存在 / null=未知（按有效处理） */
export type PtyTerminalPathValidate = (path: string) => Promise<boolean | null>;

/** 链接打开回调（宿主接编辑器打开；未接线由装配方回落内置浏览器 file:// 打开） */
export type PtyTerminalPathOpen = (target: PtyTerminalLinkTarget) => void;

/** 本地文件链接 provider 装配入参（由引擎 effect A 装配时注入） */
export type PtyTerminalPathLinkProviderOptions = {
	/** 当前会话工作目录（相对路径按此解析；OSC 可信 cwd 经引擎 cwdRef 注入） */
	getCwd(): string;
	/** 是否 Windows（决定盘符正则族，上游 _isWindows 分流） */
	isWindows(): boolean;
	/** 打开回调（装配方必填：未接线的回落逻辑由装配方封装在回调内） */
	onOpenPath(target: PtyTerminalLinkTarget): void;
	/** 存在性校验（可能未注入：返回 null 即未知） */
	validatePath(path: string): Promise<boolean | null>;
	/** 是否注入了校验能力（决定裸词候选是否放行，上游始终有 fs 校验） */
	hasValidator(): boolean;
};

// —— 上游 terminalLocalLinkDetector 正则常量（1:1 移植）——

/** Windows 盘符前缀（上游 winDrivePrefix） */
const WIN_DRIVE_PREFIX = String.raw`[a-zA-Z]:\\`;
/** Windows 路径段字符集（上游 winPathPrefix：段字符排除 空白 < > " ' : |，`:` 被排除才能接行列后缀） */
const WIN_PATH_SEGMENT_CHARS = String.raw`[^\s<>"':|]`;
/** Windows 路径主体（上游 winPathPrefix 原样：`(?:段\\)*段`） */
const WIN_PATH_PREFIX = `(?:${WIN_PATH_SEGMENT_CHARS}+\\\\)*${WIN_PATH_SEGMENT_CHARS}+`;

/** Unix 路径词字符（上游 unixLocalLinkPattern 的字符集：字母数字下标点及路径常见符号） */
const UNIX_WORD_CHARS = String.raw`[\w\.\-$\[\]()!#\'\@%&+=,:;]`;
/** Unix 点段（`.` / `..`，上游 `\.{1,2}`） */
const UNIX_DOTS = String.raw`\.{1,2}`;
/** Unix 路径主体（上游：~ / . / .. / 相对多段路径，段分隔 `/` 或 `\`） */
const UNIX_PATH_BODY = [
	'~',
	UNIX_DOTS,
	`(?:${UNIX_DOTS}|${UNIX_WORD_CHARS})+(?:[\\\\/](?:${UNIX_DOTS}|${UNIX_WORD_CHARS})+)*`,
].join('|');

/**
 * 行列后缀变体（上游 lineAndColumnLinkPatternVariants 语义 1:1）：
 * path:12 / path:12:5 / path(12) / path(12,5) / path:12,5。
 * 具体形式在前（`:12:5` 先于 `:12`），避免贪婪匹配短形式丢失列号。
 * 注：JS 正则命名捕获组跨分支不可重复，故此处只做形状约束，行/列由
 * splitLineColSuffix 从匹配文本尾部剥离解析（语义与上游命名组一致）。
 */
const LINE_COL_SUFFIX_ALTERNATION = [
	String.raw`:\d{1,5},\d{1,5}`,
	String.raw`:\d{1,5}:\d{1,5}`,
	String.raw`\(\d{1,5}(?:,\d{1,5})?\)`,
	String.raw`:\d{1,5}`,
].join('|');

/** Windows 本地路径 pattern（上游 winLocalLinkPattern：盘符前缀必选，路径段与行列后缀可选） */
const WIN_LOCAL_LINK_PATTERN = new RegExp(
	`(?<path>${WIN_DRIVE_PREFIX}(?:${WIN_PATH_PREFIX})?)(?:${LINE_COL_SUFFIX_ALTERNATION})?`,
	'g',
);
/** Unix 本地路径 pattern（上游 unixLocalLinkPattern） */
const UNIX_LOCAL_LINK_PATTERN = new RegExp(
	`(?<path>${UNIX_PATH_BODY})(?:${LINE_COL_SUFFIX_ALTERNATION})?`,
	'g',
);
/** file:// URI pattern（上游 URI detector 的 file 分支等价；WebLinksAddon 仅 http(s) 不重叠） */
const FILE_URI_PATTERN = /file:\/\/[^\s]+/g;

/** 匹配 span（收拢逻辑行文本内的字符下标区间） */
type LinkCandidate = {
	si: number;
	ei: number;
	/** 链接文本（含行列后缀，上游 link.text = 整个匹配） */
	text: string;
	/** 原始路径 token（行列后缀剥离前，供形状门槛判定） */
	rawPath: string;
	/** 解析目标（路径已按 cwd 解析） */
	target: PtyTerminalLinkTarget;
};

/** wrapped 逻辑行收拢结果：拼接文本 + 各缓冲区行成员（字符起始偏移） */
type WrappedLineRun = {
	text: string;
	members: Array<{ y: number; text: string; charStart: number }>;
};

/** wrapped 逻辑行收拢的字符窗口上限（对齐 xterm WebLinksAddon 参考实现的 2048 字符窗口） */
const WRAPPED_RUN_CHAR_LIMIT = 2048;

/**
 * 装配本地文件链接 provider（引擎 effect A 调用；返回 dispose 交装配清理）。
 * xterm 对多 provider 结果按注册序去重叠（先注册者优先）：WebLinksAddon（http(s)）
 * 在前不与本检测器的本地路径/file:// 重叠，链接可共存。
 */
export function attachPtyTerminalPathLinkProvider(
	term: XTerm,
	opts: PtyTerminalPathLinkProviderOptions,
): IDisposable {
	const provider: ILinkProvider = {
		provideLinks(bufferLineNumber: number, callback: (links: ILink[] | undefined) => void): void {
			void provideLinksAsync(term, bufferLineNumber, opts, callback);
		},
	};
	return term.registerLinkProvider(provider);
}

/** provideLinks 异步实现：收拢逻辑行 → 候选收集 → 校验 → range 换算 → 回调 */
async function provideLinksAsync(
	term: XTerm,
	bufferLineNumber: number,
	opts: PtyTerminalPathLinkProviderOptions,
	callback: (links: ILink[] | undefined) => void,
): Promise<void> {
	try {
		// alt-screen 不做链接检测（上游 xterm Linkifier 同语义）
		if (term.buffer.active.type === 'alternate') {
			callback(undefined);
			return;
		}
		const run = getWrappedLineRun(term, bufferLineNumber);
		if (!run || run.text.length === 0) {
			callback(undefined);
			return;
		}
		const candidates = collectCandidates(run.text, opts);
		const admitted = await filterCandidates(candidates, opts);
		const links: ILink[] = [];
		for (const cand of admitted) {
			const range = mapCharSpanToBufferRange(term, run, cand.si, cand.ei);
			if (!range) {
				continue;
			}
			links.push({
				range,
				text: cand.text,
				// hover 修饰：上游 hover 下划线 + pointer 光标（tooltip 从简未实现）
				decorations: { underline: true, pointerCursor: true },
				activate: (_event: MouseEvent, _text: string) => {
					opts.onOpenPath(cand.target);
				},
			});
		}
		callback(links.length > 0 ? links : undefined);
	} catch {
		// 检测异常不得阻断 xterm 链接管线：按无链接回调
		callback(undefined);
	}
}

/** 收拢 wrapped 逻辑行：从目标行回溯到逻辑行起点（isWrapped = 续行标志），再向前收满整个逻辑行 */
function getWrappedLineRun(term: XTerm, bufferLineNumber: number): WrappedLineRun | null {
	const buffer = term.buffer.active;
	const anchor = buffer.getLine(bufferLineNumber - 1);
	if (!anchor) {
		return null;
	}
	// 回溯：目标行本身是续行时逐行上溯到首个非续行（上游 wrapped 逻辑行同语义）
	let startY = bufferLineNumber - 1;
	while (startY > 0 && buffer.getLine(startY)?.isWrapped) {
		startY--;
	}
	const members: WrappedLineRun['members'] = [];
	let total = 0;
	let y = startY;
	for (;;) {
		const line = buffer.getLine(y);
		if (!line) {
			break;
		}
		// translateToString(true)：裁剪行尾空白（上游 getXtermLineContent 同语义）
		const text = line.translateToString(true);
		members.push({ y, text, charStart: total });
		total += text.length;
		if (total >= WRAPPED_RUN_CHAR_LIMIT) {
			break;
		}
		y++;
		const next = buffer.getLine(y);
		// 非续行即逻辑行终点
		if (!next?.isWrapped) {
			break;
		}
	}
	return { text: members.map((m) => m.text).join(''), members };
}

/** 候选收集：先 file:// URI，再按平台选本地路径正则族（上游 _isWindows 分流） */
function collectCandidates(runText: string, opts: PtyTerminalPathLinkProviderOptions): LinkCandidate[] {
	const out: LinkCandidate[] = [];
	// 已占用 span：本地路径候选与 file:// 候选重叠时让位（file:// 先收集）
	const spans: Array<[number, number]> = [];

	// 1) file:// URI → 解析出本地路径（上游 URI detector file 分支等价，无行列后缀）
	for (const m of runText.matchAll(FILE_URI_PATTERN)) {
		const path = fileUriToPath(m[0], opts.isWindows());
		if (!path) {
			continue;
		}
		const si = m.index ?? 0;
		const ei = si + m[0].length;
		out.push({ si, ei, text: m[0], rawPath: path, target: { path } });
		spans.push([si, ei]);
	}

	// 2) 本地路径候选（盘符族 / Unix 族按平台分流，对齐上游）
	const pattern = opts.isWindows() ? WIN_LOCAL_LINK_PATTERN : UNIX_LOCAL_LINK_PATTERN;
	for (const m of runText.matchAll(pattern)) {
		const full = m[0];
		if (!full) {
			continue;
		}
		const si = m.index ?? 0;
		const ei = si + full.length;
		// 与 file:// 候选重叠时让位（上游多 detector 交叠去重同语义）
		if (spans.some(([s, e]) => si < e && s < ei)) {
			continue;
		}
		// 行列后缀解析（上游 LocalLinkExtractor 变体语义：:12 / :12:5 / :12,5 / (12) / (12,5)）
		const parsed = splitLineColSuffix(full);
		if (!parsed || !parsed.path) {
			continue;
		}
		// URL 形态（http:// 等）不做本地路径，交 WebLinksAddon
		if (parsed.path.includes('://')) {
			continue;
		}
		const target: PtyTerminalLinkTarget = {
			path: resolveLocalLinkPath(parsed.path, opts.getCwd()),
		};
		if (parsed.line != null) {
			target.line = parsed.line;
		}
		if (parsed.col != null) {
			target.col = parsed.col;
		}
		out.push({ si, ei, text: full, rawPath: parsed.path, target });
	}
	return out;
}

/**
 * 候选过滤：上游逐条 fs 校验后才呈现链接。
 * - 注入校验能力：全部候选走 validatePath（false 剔除；null = 未知按有效，上游同语义）；
 * - 未注入：为避免裸词整屏变链接（上游靠 fs 校验兜底），按形状门槛保守放行。
 */
async function filterCandidates(
	candidates: LinkCandidate[],
	opts: PtyTerminalPathLinkProviderOptions,
): Promise<LinkCandidate[]> {
	const hasValidator = opts.hasValidator();
	const result: LinkCandidate[] = [];
	for (const cand of candidates) {
		if (!hasValidator) {
			// 未注入校验：形状门槛（绝对 / ~ 前缀 / 含路径分隔符 / 以 . 开头且带行列后缀）
			if (!isPathShapeAdmissible(cand.rawPath, cand.target.line != null)) {
				continue;
			}
		} else {
			// 校验对象为解析后的路径（fs 存在性按最终路径判定，上游同语义）
			const verdict = await opts.validatePath(cand.target.path);
			if (verdict === false) {
				continue;
			}
		}
		result.push(cand);
	}
	return result;
}

/**
 * 路径形状门槛（仅在宿主未注入 fs 校验时使用，防止裸词误报）：
 * - 绝对路径：Windows 盘符（D:\ 或 D:/）、POSIX 根（/）、UNC（\\\\）；
 * - 主目录：~ / ~/x；
 * - 工作区相对路径：含路径分隔符（a/b）或以 . 开头（./a、../a）；
 * - 带行列后缀的 . 开头候选（./a.ts:12）。
 */
function isPathShapeAdmissible(rawPath: string, hasLineSuffix: boolean): boolean {
	if (!rawPath) {
		return false;
	}
	if (/^[a-zA-Z]:[\\/]/.test(rawPath) || rawPath.startsWith('/') || rawPath.startsWith('\\\\')) {
		return true;
	}
	if (rawPath === '~' || rawPath.startsWith('~/') || rawPath.startsWith('~\\')) {
		return true;
	}
	if (rawPath.includes('/') || rawPath.includes('\\')) {
		return true;
	}
	if (rawPath.startsWith('.') && hasLineSuffix) {
		return true;
	}
	return false;
}

/**
 * 行列后缀剥离解析（上游 lineAndColumnLinkPatternVariants / LocalLinkExtractor 变体语义）：
 * 贪婪正则可能把 `(12,5)` 吞进路径主体，故从匹配文本尾部按变体逐次尝试剥离。
 * 返回 null 表示后缀形状不完整（不应发生，防御分支）。
 */
function splitLineColSuffix(text: string): { path: string; line?: number; col?: number } | null {
	// 变体顺序与 LINE_COL_SUFFIX_ALTERNATION 一致（具体在前）
	const variants: Array<{ re: RegExp; cols: 1 | 2 }> = [
		{ re: /:(\d{1,5}),(\d{1,5})$/, cols: 2 }, // path:12,5
		{ re: /:(\d{1,5}):(\d{1,5})$/, cols: 2 }, // path:12:5
		{ re: /\((\d{1,5})(?:,(\d{1,5}))?\)$/, cols: 2 }, // path(12) / path(12,5)
		{ re: /:(\d{1,5})$/, cols: 1 }, // path:12
	];
	for (const v of variants) {
		const m = v.re.exec(text);
		if (m) {
			const path = text.slice(0, m.index);
			if (!path) {
				return null;
			}
			const line = Number.parseInt(m[1], 10);
			const result: { path: string; line?: number; col?: number } = { path, line };
			if (v.cols === 2 && m[2] != null) {
				result.col = Number.parseInt(m[2], 10);
			}
			return result;
		}
	}
	return { path: text };
}

/**
 * 路径解析（上游 _resolvePath 等价；无 Node path 的 mini 实现）：
 * - 绝对路径原样返回（上游 path.resolve 对绝对路径直接返回同语义）；
 * - ~ 前缀原样返回（渲染层无主目录数据，交宿主展开）；
 * - 相对路径按 cwd 拼接并归一化 `.`/`..`（分隔符随 cwd 形态：POSIX cwd 用 /，Windows cwd 用 \）。
 */
function resolveLocalLinkPath(rawPath: string, cwd: string): string {
	if (
		/^[a-zA-Z]:[\\/]/.test(rawPath) ||
		rawPath.startsWith('/') ||
		rawPath.startsWith('\\\\') ||
		rawPath === '~' ||
		rawPath.startsWith('~/') ||
		rawPath.startsWith('~\\')
	) {
		return rawPath;
	}
	if (!cwd) {
		return rawPath;
	}
	const sep = cwd.includes('\\') ? '\\' : '/';
	const parts = cwd
		.split(/[\\/]/)
		.filter(Boolean)
		.concat(rawPath.split(/[\\/]/).filter((p) => p && p !== '.'));
	const stack: string[] = [];
	for (const part of parts) {
		if (part === '..') {
			stack.pop();
			continue;
		}
		stack.push(part);
	}
	// POSIX 根补回（split/filter 吞掉了首 `/`）；Windows 盘符根由首个 `D:` 段自然携带
	const prefix = cwd.startsWith('/') ? sep : '';
	return prefix + stack.join(sep);
}

/** file:// URI → 本地路径（Windows 还原盘符反斜杠形态；POSIX 保留；尾部标点裁剪） */
export function fileUriToPath(uri: string, isWindows: boolean): string | null {
	const rest = uri.slice('file://'.length).replace(/[.,;]+$/, '');
	let decoded: string;
	try {
		decoded = decodeURIComponent(rest);
	} catch {
		decoded = rest;
	}
	if (isWindows) {
		// file:///D:/x → D:\x
		const driveMatch = /^\/([A-Za-z]:\/.*)$/.exec(decoded);
		if (driveMatch) {
			return driveMatch[1].replace(/\//g, '\\');
		}
		// file://host/share → UNC 原样；其余按反斜杠形态
		if (!decoded.startsWith('//')) {
			return decoded.replace(/\//g, '\\');
		}
		return decoded;
	}
	return decoded;
}

/** 本地路径 → file:/// URI（未接线 onOpenPath 时回落内置浏览器打开用） */
export function toFileUri(path: string, isWindows: boolean): string {
	const forward = path.replace(/\\/g, '/');
	if (isWindows && /^[A-Za-z]:/.test(forward)) {
		return `file:///${encodeURI(forward)}`;
	}
	if (forward.startsWith('/')) {
		return `file://${encodeURI(forward)}`;
	}
	return `file:///${encodeURI(forward)}`;
}

/**
 * 字符下标区间 → 缓冲区 range（上游 convertLinkRangeToBuffer 等价）：
 * 按收拢行成员定位起始/结束行，再经 cell 宽度换算列（宽字符续体 width=0 不占独立字符）。
 * IBufferCellPosition：x 1-based；y 为 1-based 缓冲区绝对行（对齐 WebLinksAddon range 语义）。
 */
function mapCharSpanToBufferRange(
	term: XTerm,
	run: WrappedLineRun,
	si: number,
	ei: number,
): ILink['range'] | null {
	const members = run.members;
	let startMember: (typeof members)[number] | undefined;
	let endMember: (typeof members)[number] | undefined;
	for (const m of members) {
		const mEnd = m.charStart + m.text.length;
		if (!startMember && si < mEnd) {
			startMember = m;
		}
		if (ei - 1 < mEnd) {
			endMember = m;
			break;
		}
	}
	// trim 导致文本短于行成员总和时的兜底：夹到收拢文本末端
	startMember = startMember ?? members[members.length - 1];
	endMember = endMember ?? members[members.length - 1];
	if (!startMember || !endMember) {
		return null;
	}
	const startX = columnForCharIndex(term, startMember.y, si - startMember.charStart);
	const endX = columnForCharIndex(term, endMember.y, ei - 1 - endMember.charStart);
	if (startX == null || endX == null) {
		return null;
	}
	return {
		start: { x: startX, y: startMember.y + 1 },
		end: { x: endX + 1, y: endMember.y + 1 },
	};
}

/** 行内字符下标 → 1-based 列（对齐 translateToString(true) 的字符序；尾部 trim 越界时夹到行尾） */
function columnForCharIndex(term: XTerm, bufferY: number, charIndex: number): number | null {
	const line = term.buffer.active.getLine(bufferY);
	if (!line) {
		return null;
	}
	let chars = 0;
	let lastColumn = 0;
	for (let x = 0; x < line.length; x++) {
		const cell = line.getCell(x);
		if (!cell) {
			break;
		}
		// 宽字符续体（width=0）不占独立字符；宽字符本体按 1 字符计
		if (cell.getWidth() === 0) {
			continue;
		}
		if (chars === charIndex) {
			return x + 1;
		}
		chars++;
		lastColumn = x + 1;
	}
	// charIndex 超出 trim 后文本：返回行尾下一列（夹边）
	return lastColumn + 1;
}
