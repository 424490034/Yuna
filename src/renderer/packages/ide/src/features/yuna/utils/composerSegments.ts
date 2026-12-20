import { parseLeadingWorkspaceRefs } from '../utils/composerAtMention';
import {
	popMentionModifiers,
	withMentionModifiers,
	type MentionEffort,
	type MentionSpeed,
} from './modelMentionModifiers';

/** 与 Cursor 类似的斜杠命令 chip；内置向导类命令 */
export const SLASH_COMMAND_IDS = ['create-skill', 'create-rule', 'create-subagent'] as const;
export type SlashCommandId = (typeof SLASH_COMMAND_IDS)[number];
export type SlashCommandToken = SlashCommandId | string;

export const SLASH_COMMAND_WIRE: Record<SlashCommandId, string> = {
	'create-skill': '/create-skill',
	'create-rule': '/create-rule',
	'create-subagent': '/create-subagent',
};

export const CREATE_SKILL_SLUG: SlashCommandId = 'create-skill';
export const CREATE_SKILL_WIRE = SLASH_COMMAND_WIRE['create-skill'];

export function isSlashCommandId(s: string): s is SlashCommandId {
	return (SLASH_COMMAND_IDS as readonly string[]).includes(s);
}

export function slashCommandWire(command: SlashCommandToken): string {
	const normalized = String(command ?? '').trim().replace(/^\//, '');
	if (!normalized) {
		return '/';
	}
	return isSlashCommandId(normalized) ? SLASH_COMMAND_WIRE[normalized] : `/${normalized}`;
}

/** 解析用户消息时匹配 `/wire` 前缀（较长者先匹配） */
const WIRE_PARSE_ORDER: SlashCommandId[] = [...SLASH_COMMAND_IDS].sort(
	(a, b) => SLASH_COMMAND_WIRE[b].length - SLASH_COMMAND_WIRE[a].length
);

function buildSlashParseOrder(knownSlashCommands?: readonly string[]): string[] {
	const set = new Set<string>(WIRE_PARSE_ORDER);
	for (const raw of knownSlashCommands ?? []) {
		const normalized = String(raw ?? '').trim().replace(/^\//, '');
		if (!normalized) {
			continue;
		}
		set.add(normalized);
	}
	return [...set].sort((a, b) => slashCommandWire(b).length - slashCommandWire(a).length);
}

export type ComposerImageMeta = {
	mimeType: string;
	sizeBytes: number;
	width: number;
	height: number;
	sha256: string;
};

/** 文件片段来源；上传附件必须保留主进程签发的身份，普通文件引用保持默认值。 */
export type ComposerFileSegmentSource = 'workspace-reference' | 'uploaded-attachment';

/** 文件片段；旧草稿缺省来源时按工作区引用兼容。 */
export type ComposerFileSegment = {
	id: string;
	kind: 'file';
	path: string;
	imageMeta?: ComposerImageMeta;
	/** 上传附件的稳定身份，仅接受主进程签发的值。 */
	attachmentId?: string;
	/** 区分真实上传附件与 @ 文件引用。 */
	source?: ComposerFileSegmentSource;
	/** 原始上传文件名，供 DSH 上传契约使用。 */
	name?: string;
	/** 上传附件在宿主中的真实字节数。 */
	sizeBytes?: number;
	/** 目录引用（文件夹添加到对话；chip 展示与颜色区分用） */
	isDirectory?: boolean;
	/** 行范围快照（编辑器选区添加；1-based 闭区间；chip 展示与主进程按行裁剪用，不写入 wire 文本） */
	startLine?: number;
	endLine?: number;
	/** 归属工作区根键：缺省/main 为主项目，其他值为参考项目根键（用于主进程按根解析） */
	rootKey?: string;
	/** chip 展示文案覆盖（终端快照等自定义标签；缺省展示文件名） */
	label?: string;
};

export type ComposerSegment =
	| { id: string; kind: 'text'; text: string }
	| ComposerFileSegment
	| { id: string; kind: 'command'; command: SlashCommandToken }
	| { id: string; kind: 'skill'; slug: string; name: string }
	| { id: string; kind: 'knowledge_base'; baseId: number; name: string }
	| { id: string; kind: 'knowledge_item'; itemId: string; baseId: number; name: string }
	/** 模型/辅助角色提及 chip：wire 为 `@model:<selector>[:effort][:speed]`（主进程归一化为授权标签）；name 缺省（wire 解析回读）展示 selector */
	| { id: string; kind: 'model_mention'; selector: string; name?: string; effort?: MentionEffort; speed?: MentionSpeed }
	/** VS Code 风格虚拟粘贴附件：大段粘贴文本不落盘，全文随 segment/part 持久化；wire 为 `#attachment:<name>` */
	| { id: string; kind: 'paste'; name: string; text: string; lines: number }
	/** DSH 插件引用 chip：保留 owning source 与 ref，提交时经 source codec 序列化。 */
	| { id: string; kind: 'dsh_reference'; source: string; ref: string; label: string; appearance?: 'session' | 'file' | 'folder'; clipboardText: string }
	/** DSH 命令认领 chip：运行时 claim 由 session registry 保存，片段只持久化展示身份。 */
	| { id: string; kind: 'dsh_command'; name: string; token: string };

/** 编辑器选区行范围（1-based 闭区间）：chip 行号展示与点击跳转预览用 */
export type ComposerLineRange = { startLine: number; endLine: number };

/** 调用自定义 Skill 的 wire 前缀：与后端 agentMessagePrep 的 `./slug` 正则保持一致 */
export function skillInvocationWire(slug: string): string {
	const normalized = String(slug ?? '').trim().replace(/^\.\//, '');
	return `./${normalized}`;
}

/** 粘贴附件引用 wire token：与 VS Code chatVariableLeader 形态一致（`#attachment:<name>`） */
export function pasteAttachmentWire(name: string): string {
	return `#attachment:${name}`;
}

/** 大文本粘贴转附件阈值（VS Code `chat.pasteAsAttachmentThreshold` 缺省同值） */
export const PASTED_TEXT_ARTIFACT_DEFAULT_MIN_LENGTH = 10_000;
/** 双条件之一：超长单行（URL/堆栈帧）保留内联，仅"文档状"文本转附件（VS Code 同值） */
export const PASTED_TEXT_ARTIFACT_MIN_LINES = 10;

export type PastedTextArtifact = {
	name: string;
	text: string;
	lines: number;
};

function countLinesOf(value: string): number {
	return value.split(/\r\n|\r|\n/).length;
}

/**
 * 大段粘贴文本转虚拟附件（1:1 移植 VS Code createPastedTextArtifact）：
 * 字符数超过 minLength 且行数 ≥ MIN_LINES 才转；命名去重 `Pasted text #N`（nameFn 定制文案）。
 */
export function createPastedTextArtifact(
	text: string,
	existingNames: readonly string[],
	options?: {
		readonly minLength?: number;
		readonly nameFn?: (index: number) => string;
	}
): PastedTextArtifact | undefined {
	const trimmed = text.trim();
	const minLength = options?.minLength ?? PASTED_TEXT_ARTIFACT_DEFAULT_MIN_LENGTH;
	if (trimmed.length < minLength || countLinesOf(trimmed) < PASTED_TEXT_ARTIFACT_MIN_LINES) {
		return undefined;
	}
	const nameFn = options?.nameFn ?? ((index: number) => `Pasted text #${index}`);
	let index = 1;
	let name: string;
	do {
		name = nameFn(index);
		index += 1;
	} while (existingNames.includes(name));
	return { name, text, lines: countLinesOf(text) };
}

/** 组合器附件持久化结果（拖放/粘贴文件落盘后返回给 UI） */
export type PersistedComposerAttachment = {
	relPath: string;
	/** 主进程签发的附件身份；旧调用方省略时仍可作为普通展示引用。 */
	attachmentId?: string;
	/** 保存接口返回的真实上传来源。 */
	source?: 'uploaded-attachment';
	/** 主进程保存前清洗的文件名。 */
	name?: string;
	imageMeta?: ComposerImageMeta;
};

export function newSegmentId(): string {
	return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function mergeAdjacentText(segments: ComposerSegment[]): ComposerSegment[] {
	const out: ComposerSegment[] = [];
	for (const s of segments) {
		if (s.kind === 'text' && s.text === '') {
			continue;
		}
		const last = out[out.length - 1];
		if (s.kind === 'text' && last?.kind === 'text') {
			last.text += s.text;
		} else {
			out.push(s);
		}
	}
	return out;
}

/**
 * 归一化输入框片段：清掉「纯空白文本段」与「首行前导换行」。
 *
 * 背景：富文本输入框用 `<br>` 表示换行；插入 chip（文件/命令/技能/知识库）时会在
 * chip 前后留下 `<br>` 占位（见 composerRichDom 的 insertFileChipAtCaret），
 * 回读时 `<br>` 被转成 `\n`，于是产生「仅含换行」的文本段。
 * 已发送气泡按固定行数 clamp（`-webkit-line-clamp`），首行只有换行时，
 * chip 与正文被整体挤到第二行并裁掉，气泡最终只剩一个省略号。
 *
 * 规则：
 * 1. 空文本段直接丢弃；
 * 2. 存在 chip 时丢弃纯空白文本段（chip 与正文之间的空白不承载信息）；
 * 3. 首行文本段去掉前导换行（消息不会以换行开头，前导换行只会让气泡首行落空）。
 */
export function normalizeComposerSegments(segments: ComposerSegment[]): ComposerSegment[] {
	const hasChip = segments.some((s) => s.kind !== 'text');
	const kept: ComposerSegment[] = [];
	for (const s of segments) {
		if (s.kind !== 'text') {
			kept.push(s);
			continue;
		}
		if (s.text.length === 0) {
			continue;
		}
		if (hasChip && s.text.trim().length === 0) {
			continue;
		}
		kept.push(s);
	}
	const firstTextIndex = kept.findIndex((s) => s.kind === 'text');
	if (firstTextIndex >= 0) {
		const firstText = kept[firstTextIndex] as Extract<ComposerSegment, { kind: 'text' }>;
		const stripped = firstText.text.replace(/^[\r\n]+/, '');
		if (stripped !== firstText.text) {
			if (stripped.length === 0) {
				kept.splice(firstTextIndex, 1);
			} else {
				kept[firstTextIndex] = { ...firstText, text: stripped };
			}
		}
	}
	return kept;
}

const SEG_CONTENT_KEY_SEP = '\u241e';

/** 对比 props 与 DOM 读回是否同一内容（忽略 segment id）；纯文本 `/create-skill` 与 command chip 的 key 不同 */
export function segmentsContentKey(segments: ComposerSegment[]): string {
	const norm = mergeAdjacentText(segments);
	return norm
		.map((s) => {
			if (s.kind === 'text') {
				return `t:${s.text}`;
			}
			if (s.kind === 'file') {
				// info 根键/行范围参与内容键：无附加项时保持旧格式，避免同路径不同引用误判相等
				const range = s.startLine != null ? `\u241f${s.startLine}-${s.endLine ?? s.startLine}` : '';
				const label = s.label ? `\u241f${s.label}` : '';
				const attachment = s.source === 'uploaded-attachment'
					? `\u241fatt:${s.attachmentId ?? ''}:${s.name ?? ''}`
					: '';
				return s.rootKey
					? `f:${s.rootKey}\u241f${s.path}${range}${label}${attachment}`
					: `f:${s.path}${range}${label}${attachment}`;
			}
			if (s.kind === 'skill') {
				return `s:${s.slug}`;
			}
			if (s.kind === 'knowledge_base') {
				return `kb:${s.baseId}`;
			}
			if (s.kind === 'knowledge_item') {
				return `kbi:${s.itemId}`;
			}
			if (s.kind === 'model_mention') {
				return `mm:${withMentionModifiers(s.selector, { effort: s.effort, speed: s.speed })}`;
			}
			if (s.kind === 'paste') {
				return `p:${s.name}:${s.text}`;
			}
			if (s.kind === 'dsh_reference') {
				return `dr:${s.source}:${s.ref}:${s.clipboardText}`;
			}
			if (s.kind === 'dsh_command') {
				return `dc:${s.token}`;
			}
			return `c:${s.command}`;
		})
		.join(SEG_CONTENT_KEY_SEP);
}

/** 菜单触发前缀的全角→半角归一（仅用于 DOM 文本与 wire 的前缀比对，不改写 wire 输出） */
function normalizeMenuTriggerPrefix(tx: string): string {
	return tx.replace(/^。\/|^．\/|^。／|^．／/, './').replace(/^／/, '/');
}

/** props 已是某 slash chip，DOM 仍为纯文本 `/…`（含无空格紧贴后缀） */
export function isSlashCommandDomPendingUpgrade(
	segments: ComposerSegment[],
	domSegs: ComposerSegment[]
): boolean {
	const norm = mergeAdjacentText(segments);
	const p0 = norm[0];
	const d0 = domSegs[0];
	if (p0?.kind !== 'command') {
		return false;
	}
	if (d0?.kind !== 'text') {
		return false;
	}
	const wire = slashCommandWire(p0.command);
	const tx = normalizeMenuTriggerPrefix(d0.text);
	if (tx === wire || tx.startsWith(wire)) {
		return true;
	}
	// 菜单里通过键盘选中了“非前缀扩展”的命令时，DOM 里仍可能是旧的 `/cr`，
	// 这时也应该允许把纯文本升级成真正的 slash chip。
	// info 合并菜单 `./` 触发态选中命令行同理（DOM 为 `./查询词`），一并放行
	if (!tx.startsWith('/') && !tx.startsWith('./')) {
		return false;
	}
	const domSlashToken = tx.match(/^\.?\/\S*/)?.[0] ?? '';
	if (!domSlashToken) {
		return false;
	}
	const domTail = tx.slice(domSlashToken.length).replace(/^\s+/, '');
	const propTail = segmentsToWireText(norm.slice(1)).replace(/^\s+/, '');
	return domTail === propTail;
}

/** props 已是某 skill chip，DOM 仍为菜单触发前缀纯文本（`./...` / `/查询词`；全角前缀已归一） */
export function isSkillInvocationDomPendingUpgrade(
	segments: ComposerSegment[],
	domSegs: ComposerSegment[]
): boolean {
	const norm = mergeAdjacentText(segments);
	const p0 = norm[0];
	const d0 = domSegs[0];
	if (p0?.kind !== 'skill') {
		return false;
	}
	if (d0?.kind !== 'text') {
		return false;
	}
	const wire = skillInvocationWire(p0.slug);
	const tx = normalizeMenuTriggerPrefix(d0.text);
	if (tx === wire || tx.startsWith(wire)) {
		return true;
	}
	// info 合并菜单单 `/` 触发时 DOM 仍是 `/查询词`（非 `./` 前缀）：
	// info 键盘/鼠标选中技能行后须允许把纯文本升级成 skill chip（同 slash 分支兜底）
	if (!tx.startsWith('./') && !tx.startsWith('/')) {
		return false;
	}
	const domSkillToken = tx.match(/^\.?\/\S*/)?.[0] ?? '';
	if (!domSkillToken) {
		return false;
	}
	const domTail = tx.slice(domSkillToken.length).replace(/^\s+/, '');
	const propTail = segmentsToWireText(norm.slice(1)).replace(/^\s+/, '');
	return domTail === propTail;
}

/**
 * 文件/command 与紧随其后的正文之间若缺少空白，在 wire 中补一个 ASCII 空格，
 * 避免 `@path` 与后续字符粘连后被最长前缀匹配吃进路径（如 `@foo.tshello`）。
 * 历史消息里可能仍是 ZWNJ（\u200c），解析端保留兼容。
 */
const FILE_REF_GLUE_SPACE = ' ';

/**
 * `@` 仅在这些前置字符后更可能是文件引用，避免 `user@mail.com` 误判。
 * 发送端写入的 wire 在 `@` 前通常有空格/行首/括号等。
 */
function isLikelyAtFileStart(text: string, atIndex: number): boolean {
	if (atIndex === 0) {
		return true;
	}
	const prev = text[atIndex - 1]!;
	return /[\s([{<'"\n\r:：,，（【「『]/.test(prev);
}

/** 历史 wire 若缺少分隔符，可能出现 `@foo.tshello`；从右侧剥掉误粘的字母后缀 */
function peelGluedTextAfterExtension(raw: string): string {
	const m = raw.match(/^(.+\.([A-Za-z0-9]{1,12}))([A-Za-z][A-Za-z0-9_]*)$/);
	if (m && m[3].length >= 2) {
		return m[1]!;
	}
	return raw;
}

function looksLikeFileRefPath(raw: string): boolean {
	const p = raw.replace(/\\/g, '/');
	if (p.length === 0) {
		return false;
	}
	if (p.includes('/')) {
		return true;
	}
	if (p.startsWith('.')) {
		return true;
	}
	if (/\.[A-Za-z0-9]{1,12}$/.test(p)) {
		return true;
	}
	if (/^[\w-]+\.[\w.-]+$/.test(p)) {
		return true;
	}
	return false;
}

/** 扫描 `@` 后路径体时在此类字符处停止（`.` 不在内，以便匹配 `foo.ts`） */
function isAtPathScanTerminator(c: string): boolean {
	const code = c.charCodeAt(0);
	if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
		return true;
	}
	if (code >= 0x2000 && code <= 0x200f) {
		return true;
	}
	if (',;:!?()[]{}<>\'"「」『』【】（）｛｝。，、；：！？'.includes(c)) {
		return true;
	}
	return false;
}

/** 扫描 `@model:` 选择器时在此类字符处停止（允许 `:`，以容纳条目 id 与后缀） */
function isModelMentionTokenTerminator(c: string): boolean {
	const code = c.charCodeAt(0);
	if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
		return true;
	}
	if (code >= 0x2000 && code <= 0x200f) {
		return true;
	}
	if (',;!?()[]{}<>\'"「」『』【】（）｛｝。，、；！？：'.includes(c)) {
		return true;
	}
	return false;
}

function heuristicMatchAtPath(text: string, atIndex: number): { path: string; scanEnd: number } | null {
	if (!isLikelyAtFileStart(text, atIndex)) {
		return null;
	}
	let k = atIndex + 1;
	let rawFull = '';
	while (k < text.length) {
		const c = text[k]!;
		if (isAtPathScanTerminator(c)) {
			break;
		}
		rawFull += c;
		k++;
	}
	if (rawFull.length === 0) {
		return null;
	}
	const path = peelGluedTextAfterExtension(rawFull);
	if (!looksLikeFileRefPath(path)) {
		return null;
	}
	return { path, scanEnd: k };
}

/** 发送给后端的纯文本：与内联 chip 顺序一致 */
export function segmentsToWireText(segments: ComposerSegment[]): string {
	let out = '';
	for (let k = 0; k < segments.length; k++) {
		const s = segments[k]!;
		if (s.kind === 'text') {
			out += s.text;
		} else if (s.kind === 'command') {
			out += slashCommandWire(s.command);
			const next = segments[k + 1];
			if (next?.kind === 'text' && next.text.length > 0 && !/^\s/u.test(next.text)) {
				out += FILE_REF_GLUE_SPACE;
			} else if (next?.kind === 'file') {
				out += FILE_REF_GLUE_SPACE;
			}
		} else if (s.kind === 'skill') {
			out += skillInvocationWire(s.slug);
			const next = segments[k + 1];
			if (next?.kind === 'text' && next.text.length > 0 && !/^\s/u.test(next.text)) {
				out += FILE_REF_GLUE_SPACE;
			} else if (next?.kind === 'file' || next?.kind === 'command') {
				out += FILE_REF_GLUE_SPACE;
			}
		} else if (s.kind === 'knowledge_base') {
			out += `@kb:${s.baseId}`;
			const next = segments[k + 1];
			if (next?.kind === 'text' && next.text.length > 0 && !/^\s/u.test(next.text)) {
				out += FILE_REF_GLUE_SPACE;
			}
		} else if (s.kind === 'knowledge_item') {
			out += `@kbi:${s.itemId}`;
			const next = segments[k + 1];
			if (next?.kind === 'text' && next.text.length > 0 && !/^\s/u.test(next.text)) {
				out += FILE_REF_GLUE_SPACE;
			}
		} else if (s.kind === 'model_mention') {
			// info 模型提及 wire：空白分隔 token，与主进程 MODEL_MENTION_TOKEN_RE 口径一致；后缀按 effort→speed 规范顺序
			out += `@model:${withMentionModifiers(s.selector, { effort: s.effort, speed: s.speed })}`;
			const next = segments[k + 1];
			if (next?.kind === 'text' && next.text.length > 0 && !/^\s/u.test(next.text)) {
				out += FILE_REF_GLUE_SPACE;
			}
		} else if (s.kind === 'paste') {
			// info 粘贴附件 wire：VS Code 形态 `#attachment:<name>`；主进程注入全文后剥离 token
			out += pasteAttachmentWire(s.name);
			const next = segments[k + 1];
			if (next?.kind === 'text' && next.text.length > 0 && !/^\s/u.test(next.text)) {
				out += FILE_REF_GLUE_SPACE;
			}
		} else if (s.kind === 'dsh_reference') {
			// 普通 IDE wire 只保留可读回退；DSH 提交会走 owning source codec，不依赖此文本。
			out += s.clipboardText;
			const next = segments[k + 1];
			if (next?.kind === 'text' && next.text.length > 0 && !/^\s/u.test(next.text)) out += FILE_REF_GLUE_SPACE;
		} else if (s.kind === 'dsh_command') {
			out += s.token;
			const next = segments[k + 1];
			if (next?.kind === 'text' && next.text.length > 0 && !/^\s/u.test(next.text)) out += FILE_REF_GLUE_SPACE;
		} else if (s.kind === 'file') {
			out += `@${s.path}`;
			const next = segments[k + 1];
			if (next?.kind === 'text' && next.text.length > 0 && !/^\s/u.test(next.text)) {
				out += FILE_REF_GLUE_SPACE;
			}
		}
	}
	return out;
}

/** 将用户消息解析为 segments（兼容旧版「首行全是 @路径」格式） */
export function userMessageToSegments(
	content: string,
	_knownPaths?: readonly string[],
	knownSlashCommands?: readonly string[]
): ComposerSegment[] {
	const trimmedStart = content.replace(/^\uFEFF/, '');
	for (const cmd of buildSlashParseOrder(knownSlashCommands)) {
		const wire = slashCommandWire(cmd);
		if (trimmedStart.startsWith(wire)) {
			let rest = trimmedStart.slice(wire.length);
			if (rest.startsWith(FILE_REF_GLUE_SPACE)) {
				rest = rest.slice(1);
			} else if (rest.startsWith('\u200c')) {
				rest = rest.slice(1);
			} else {
				rest = rest.replace(/^\s+/, '');
			}
			const tailSegs = rest.length > 0 ? wirePlainToSegments(rest) : [];
			return normalizeComposerSegments(
				mergeAdjacentText([{ id: newSegmentId(), kind: 'command', command: cmd }, ...tailSegs]),
			);
		}
	}
	const legacy = parseLeadingWorkspaceRefs(content);
	if (legacy.refs.length > 0) {
		const parts: ComposerSegment[] = legacy.refs.map((p) => ({
			id: newSegmentId(),
			kind: 'file' as const,
			path: p,
		}));
		if (legacy.body) {
			parts.push({ id: newSegmentId(), kind: 'text', text: legacy.body });
		}
		return normalizeComposerSegments(mergeAdjacentText(parts));
	}
	return normalizeComposerSegments(wirePlainToSegments(content));
}

/** 检查字符是否为文件引用的边界字符（路径后应该跟这些字符之一才算有效引用） */
export function isFileRefBoundary(char: string | undefined): boolean {
	if (!char) return true; // 字符串结尾是有效边界
	const code = char.charCodeAt(0);
	// 空白类
	if (char === ' ' || char === '\t' || char === '\n' || char === '\r') return true;
	// 标点符号类
	if (code >= 0x2000 && code <= 0x200f) return true; // 各种空格和不可见字符（包括 ZWNJ \u200c）
	if ('.,;:!?()[]{}<>\'"「」『』【】（）｛｝。，、；：！？'.includes(char)) return true;
	return false;
}

/**
 * 按启发式解析内联 `@相对路径`（不依赖全量 knownPaths）。
 * 发送端已写入合法 wire；渲染端只做展示级切分，避免 O(N) 路径验证。
 * `@model:<selector>` token 先于路径启发式识别（模型提及 chip，selector 不含空白）。
 */
export function wirePlainToSegments(text: string, _knownPaths?: readonly string[]): ComposerSegment[] {
	const out: ComposerSegment[] = [];
	let i = 0;
	let textBuf = '';
	const flush = () => {
		if (textBuf) {
			out.push({ id: newSegmentId(), kind: 'text', text: textBuf });
			textBuf = '';
		}
	};
	while (i < text.length) {
		if (text[i] === '@' || text[i] === '\uFF03') {
			// info 模型提及 token（`@model:` 前缀，边界字符终结；发送端保证空白分隔；允许选择器含冒号）
			const norm = text.slice(i, i + 7).toLowerCase();
			if (norm === '@model:' || norm === '\uFF03model:') {
				let k = i + 7;
				let selectorRaw = '';
				while (k < text.length && !isModelMentionTokenTerminator(text[k]!)) {
					selectorRaw += text[k]!;
					k += 1;
				}
				if (selectorRaw.length > 0) {
					flush();
					const { base, modifiers } = popMentionModifiers(selectorRaw);
					out.push({
						id: newSegmentId(),
						kind: 'model_mention',
						selector: base,
						...(modifiers.effort ? { effort: modifiers.effort } : {}),
						...(modifiers.speed ? { speed: modifiers.speed } : {}),
					});
					i = k;
					while (text[i] === '\u200c' || text[i] === '\u200b') {
						i += 1;
					}
					continue;
				}
			}
			const hit = heuristicMatchAtPath(text, i);
			if (hit) {
				flush();
				out.push({ id: newSegmentId(), kind: 'file', path: hit.path });
				const pathStart = i + 1;
				const junk = text.slice(pathStart + hit.path.length, hit.scanEnd);
				if (junk) {
					textBuf += junk;
				}
				i = hit.scanEnd;
				while (text[i] === '\u200c' || text[i] === '\u200b') {
					i += 1;
				}
				continue;
			}
		}
		let j = i + 1;
		while (j < text.length && text[j] !== '@' && text[j] !== '\uFF03') {
			j++;
		}
		textBuf += text.slice(i, j);
		i = j;
	}
	flush();
	return mergeAdjacentText(out);
}

export function segmentsTrimmedEmpty(segments: ComposerSegment[]): boolean {
	if (segments.length === 0) {
		return true;
	}
	const first = segments[0];
	if (first?.kind === 'command' && isSlashCommandId(first.command)) {
		const tail = segments.slice(1);
		return segmentsToWireText(tail).trim().length === 0;
	}
	if (first?.kind === 'skill') {
		/* 仅含 ./skill 前缀也视为非空：后端会把 skill 指引注入系统块，允许直接发送 */
		return false;
	}
	return segmentsToWireText(segments).trim().length === 0;
}

export function getLeadingWizardCommand(segments: ComposerSegment[]): SlashCommandId | null {
	const s = segments[0];
	return s?.kind === 'command' && isSlashCommandId(s.command) ? s.command : null;
}

/** @deprecated 使用 getLeadingWizardCommand(segments) === 'create-skill' */
export function isCreateSkillComposerTurn(segments: ComposerSegment[]): boolean {
	return getLeadingWizardCommand(segments) === 'create-skill';
}
