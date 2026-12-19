import { newSegmentId, normalizeComposerSegments, pasteAttachmentWire, skillInvocationWire, type ComposerSegment, type SlashCommandToken } from '../utils/composerSegments';
import { withMentionModifiers, type MentionEffort, type MentionSpeed } from './modelMentionModifiers';

export const THREAD_SCHEMA_VERSION_LEGACY = 1 as const;
export const THREAD_SCHEMA_VERSION_CURRENT = 2 as const;
export type ThreadSchemaVersion = typeof THREAD_SCHEMA_VERSION_LEGACY | typeof THREAD_SCHEMA_VERSION_CURRENT;

export type TextPart = {
	kind: 'text';
	text: string;
};

export type FileRefPart = {
	kind: 'file_ref';
	relPath: string;
	/** 宿主签发的附件身份；用于重启后关联上传与持久消息。 */
	attachmentId?: string;
	/** 官方文件引用大小；用于恢复回执附件。 */
	sizeBytes?: number;
	/** 目录引用（文件夹添加到对话；chip 展示与颜色区分用） */
	isDir?: boolean;
	/** 行范围快照（编辑器选区添加；1-based 闭区间；主进程按行裁剪注入内容；不进入 wire 文本） */
	startLine?: number;
	endLine?: number;
	/** 归属工作区根键：缺省/main 为主项目，其他值为参考项目根键（用于主进程按根解析） */
	rootKey?: string;
	/** chip 展示文案覆盖（终端快照等自定义标签；发送/重载后仍按此展示） */
	label?: string;
};

export type ImageRefPart = {
	kind: 'image_ref';
	relPath: string;
	/** 宿主签发的附件身份；用于重启后关联上传与持久消息。 */
	attachmentId?: string;
	mimeType: string;
	sizeBytes: number;
	width: number;
	height: number;
	sha256: string;
	/** Runtime-only: set when send-time sha256 diverges from the cached one. Not persisted. */
	staleRef?: boolean;
};

export type CommandPart = {
	kind: 'command';
	command: SlashCommandToken;
};

/** 用户显式调用的 Skill；发送 wire 仍为 `./slug`，`name` 仅用于气泡 chip 展示 */
export type SkillInvokePart = {
	kind: 'skill_invoke';
	slug: string;
	name: string;
};

/** 知识库（整库）引用：模型按 baseId 用 kb__search 自行检索 */
export type KnowledgeBaseRefPart = {
	kind: 'knowledge_base_ref';
	baseId: number;
	name: string;
};

/** 知识库文档引用：模型按 itemId 用 kb__read 读取正文 */
export type KnowledgeItemRefPart = {
	kind: 'knowledge_item_ref';
	itemId: string;
	baseId: number;
	name: string;
};

/** 模型/辅助角色提及引用：wire 为 `@model:<selector>[:effort][:speed]`（主进程归一化为授权标签） */
export type ModelMentionRefPart = {
	kind: 'model_mention_ref';
	selector: string;
	name: string;
	/** 思考档位后缀（可缺省） */
	effort?: MentionEffort;
	/** 速度后缀（可缺省） */
	speed?: MentionSpeed;
};

/** VS Code 风格虚拟粘贴附件引用：全文随 part 持久化（不落盘），发送时主进程注入正文 */
export type PasteRefPart = {
	kind: 'paste_ref';
	name: string;
	text: string;
	lines: number;
};

export type UserMessagePart =
	| TextPart
	| FileRefPart
	| ImageRefPart
	| CommandPart
	| SkillInvokePart
	| KnowledgeBaseRefPart
	| KnowledgeItemRefPart
	| ModelMentionRefPart
	| PasteRefPart;

const IMAGE_EXT_TO_MIME: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	webp: 'image/webp',
	gif: 'image/gif',
};

export function imageMimeFromExt(ext: string): string | null {
	const key = ext.replace(/^\./, '').toLowerCase();
	return IMAGE_EXT_TO_MIME[key] ?? null;
}

export function isImagePath(relPath: string): boolean {
	const m = relPath.match(/\.([a-zA-Z0-9]+)$/);
	if (!m) {
		return false;
	}
	return imageMimeFromExt(m[1]!) !== null;
}

export function hasAnyImagePart(parts: UserMessagePart[] | undefined): boolean {
	return !!parts?.some((p) => p.kind === 'image_ref');
}

/**
 * Derive the plain-text `content` cache from structured parts.
 *
 * Keep in sync with `ChatComposer` wire format: `file_ref` -> `@<relPath>`,
 * `image_ref` -> `@<relPath>` (same form — renderer distinguishes by lookup).
 * Commands prepend as-is. `skill_invoke` 序列化为 `./slug`（与后端一致）。
 * `content` is a display/fallback cache only; the
 * structured `parts` remain the single source of truth for send/estimate.
 */
/**
 * Map composer UI segments to persistable user message parts.
 * File segments with image metadata become `image_ref`; file segments
 * pointing at known image extensions without metadata are treated as
 * best-effort `image_ref` with zeroed dimensions (resolver re-reads at
 * send time). Non-image files become `file_ref`.
 */
export function segmentsToParts(segments: ComposerSegment[]): UserMessagePart[] {
	const out: UserMessagePart[] = [];
	// 归一化后再落库：丢弃纯空白文本段与首行前导换行（避免历史气泡首行落空只剩省略号）
	for (const s of segments) {
		if (s.kind === 'text') {
			if (s.text.length > 0) {
				out.push({ kind: 'text', text: s.text });
			}
			continue;
		}
		if (s.kind === 'command') {
			out.push({ kind: 'command', command: s.command });
			continue;
		}
		if (s.kind === 'skill') {
			const slug = String(s.slug ?? '').trim().replace(/^\.\//, '');
			const name = String(s.name ?? '').trim();
			if (slug.length > 0) {
				out.push({ kind: 'skill_invoke', slug, name: name.length > 0 ? name : slug });
			}
			continue;
		}
		if (s.kind === 'knowledge_base') {
			out.push({ kind: 'knowledge_base_ref', baseId: s.baseId, name: s.name });
			continue;
		}
		if (s.kind === 'knowledge_item') {
			out.push({ kind: 'knowledge_item_ref', itemId: s.itemId, baseId: s.baseId, name: s.name });
			continue;
		}
		if (s.kind === 'model_mention') {
			out.push({
				kind: 'model_mention_ref',
				selector: s.selector,
				name: s.name?.trim() || s.selector,
				...(s.effort ? { effort: s.effort } : {}),
				...(s.speed ? { speed: s.speed } : {}),
			});
			continue;
		}
		if (s.kind === 'paste') {
			out.push({ kind: 'paste_ref', name: s.name, text: s.text, lines: s.lines });
			continue;
		}
		if (s.kind === 'file' && s.imageMeta) {
			out.push({
				kind: 'image_ref',
				relPath: s.path,
				...(s.attachmentId ? { attachmentId: s.attachmentId } : {}),
				mimeType: s.imageMeta.mimeType,
				sizeBytes: s.imageMeta.sizeBytes,
				width: s.imageMeta.width,
				height: s.imageMeta.height,
				sha256: s.imageMeta.sha256,
			});
			continue;
		}
		if (s.kind === 'file' && isImagePath(s.path)) {
			out.push({
				kind: 'image_ref',
				relPath: s.path,
				...(s.attachmentId ? { attachmentId: s.attachmentId } : {}),
				mimeType: imageMimeFromExt(s.path.split('.').pop() ?? '') ?? 'application/octet-stream',
				sizeBytes: 0,
				width: 0,
				height: 0,
				sha256: '',
			});
			continue;
		}
		if (s.kind === 'file') {
			out.push({ kind: 'file_ref', relPath: s.path, ...(s.attachmentId ? { attachmentId: s.attachmentId } : {}), ...(s.isDirectory ? { isDir: true } : {}), ...(s.startLine != null ? { startLine: s.startLine, endLine: s.endLine ?? s.startLine } : {}), ...(s.rootKey ? { rootKey: s.rootKey } : {}), ...(s.label ? { label: s.label } : {}), ...(typeof s.sizeBytes === 'number' ? { sizeBytes: s.sizeBytes } : {}) });
		}
	}
	return out;
}

export function partsContainImages(parts: UserMessagePart[] | undefined): boolean {
	return !!parts?.some((p) => p.kind === 'image_ref');
}

/**
 * Inverse of `segmentsToParts`: produce display-ready composer segments from
 * persisted `parts`. Images/files both map to `kind: 'file'` (renderer already
 * distinguishes visually by extension). Image meta is preserved so follow-on
 * re-send keeps the cached sha256/dims instead of re-probing. Text parts are
 * merged with neighbouring text so `UserMessageRich` doesn't render split
 * `<span>`s for what was one composer text run.
 */
export function partsToSegments(parts: UserMessagePart[]): ComposerSegment[] {
	const out: ComposerSegment[] = [];
	for (const p of parts) {
		if (p.kind === 'text') {
			if (p.text.length === 0) {
				continue;
			}
			const last = out[out.length - 1];
			if (last?.kind === 'text') {
				last.text += p.text;
				continue;
			}
			out.push({ id: newSegmentId(), kind: 'text', text: p.text });
			continue;
		}
		if (p.kind === 'command') {
			out.push({ id: newSegmentId(), kind: 'command', command: p.command });
			continue;
		}
		if (p.kind === 'skill_invoke') {
			const slug = String(p.slug ?? '').trim().replace(/^\.\//, '');
			const name = String(p.name ?? '').trim();
			if (slug.length === 0) {
				continue;
			}
			out.push({
				id: newSegmentId(),
				kind: 'skill',
				slug,
				name: name.length > 0 ? name : slug,
			});
			continue;
		}
		if (p.kind === 'knowledge_base_ref') {
			out.push({ id: newSegmentId(), kind: 'knowledge_base', baseId: p.baseId, name: p.name });
			continue;
		}
		if (p.kind === 'knowledge_item_ref') {
			out.push({ id: newSegmentId(), kind: 'knowledge_item', itemId: p.itemId, baseId: p.baseId, name: p.name });
			continue;
		}
		if (p.kind === 'model_mention_ref') {
			out.push({
				id: newSegmentId(),
				kind: 'model_mention',
				selector: p.selector,
				name: p.name,
				...(p.effort ? { effort: p.effort } : {}),
				...(p.speed ? { speed: p.speed } : {}),
			});
			continue;
		}
		if (p.kind === 'paste_ref') {
			out.push({ id: newSegmentId(), kind: 'paste', name: p.name, text: p.text, lines: p.lines });
			continue;
		}
		if (p.kind === 'image_ref') {
			out.push({
				id: newSegmentId(),
				kind: 'file',
				path: p.relPath,
				...(p.attachmentId ? { attachmentId: p.attachmentId, source: 'uploaded-attachment' as const } : {}),
				imageMeta: {
					mimeType: p.mimeType,
					sizeBytes: p.sizeBytes,
					width: p.width,
					height: p.height,
					sha256: p.sha256,
				},
			});
			continue;
		}
		out.push({ id: newSegmentId(), kind: 'file', path: p.relPath, ...(p.attachmentId ? { attachmentId: p.attachmentId, source: 'uploaded-attachment' as const } : {}), ...(p.isDir ? { isDirectory: true } : {}), ...(p.startLine != null ? { startLine: p.startLine, endLine: p.endLine ?? p.startLine } : {}), ...(p.rootKey ? { rootKey: p.rootKey } : {}), ...(p.label ? { label: p.label } : {}), ...(typeof p.sizeBytes === 'number' ? { sizeBytes: p.sizeBytes } : {}) });
	}
	// 归一化后再渲染：历史消息里遗留的「仅含换行」文本段会让气泡首行落空，
	// 配合气泡行数 clamp 会导致整条消息只剩省略号
	return normalizeComposerSegments(out);
}

/** 从结构化 parts 提取知识库（整库）id（去重；无则 undefined） */
export function collectKnowledgeBaseIds(parts: UserMessagePart[] | undefined): number[] | undefined {
	const ids = (parts ?? [])
		.filter((p): p is KnowledgeBaseRefPart => p.kind === 'knowledge_base_ref')
		.map((p) => p.baseId)
		.filter((id) => Number.isInteger(id) && id > 0);
	return ids.length > 0 ? Array.from(new Set(ids)) : undefined;
}

/** 从结构化 parts 提取知识库文档项 id（去重；无则 undefined） */
export function collectKnowledgeItemIds(parts: UserMessagePart[] | undefined): string[] | undefined {
	const ids = (parts ?? [])
		.filter((p): p is KnowledgeItemRefPart => p.kind === 'knowledge_item_ref')
		.map((p) => p.itemId)
		.filter((id) => id.length > 0);
	return ids.length > 0 ? Array.from(new Set(ids)) : undefined;
}

export function deriveContentFromParts(parts: UserMessagePart[]): string {
	// 归一化：存在 chip 时丢弃纯空白文本段，避免派生文案出现游离换行
	const hasChip = parts.some((p) => p.kind !== 'text');
	const normalized = hasChip
		? parts.filter((p) => p.kind !== 'text' || p.text.trim().length > 0)
		: parts;
	let out = '';
	for (let i = 0; i < normalized.length; i++) {
		const p = normalized[i]!;
		if (p.kind === 'text') {
			out += p.text;
			continue;
		}
		if (p.kind === 'command') {
			const slash = String(p.command).startsWith('/') ? String(p.command) : `/${String(p.command)}`;
			out += slash;
			const next = normalized[i + 1];
			if (next && next.kind === 'text' && next.text.length > 0 && !/^\s/.test(next.text)) {
				out += ' ';
			} else if (
				next &&
				(next.kind === 'file_ref' || next.kind === 'image_ref' || next.kind === 'skill_invoke')
			) {
				out += ' ';
			}
			continue;
		}
		if (p.kind === 'skill_invoke') {
			out += skillInvocationWire(p.slug);
			const next = normalized[i + 1];
			if (next && next.kind === 'text' && next.text.length > 0 && !/^\s/.test(next.text)) {
				out += ' ';
			} else if (
				next &&
				(next.kind === 'file_ref' ||
					next.kind === 'image_ref' ||
					next.kind === 'command' ||
					next.kind === 'skill_invoke')
			) {
				out += ' ';
			}
			continue;
		}
		if (p.kind === 'knowledge_base_ref') {
			out += `@kb:${p.baseId}`;
			const next = normalized[i + 1];
			if (next && next.kind === 'text' && next.text.length > 0 && !/^\s/.test(next.text)) {
				out += ' ';
			}
			continue;
		}
		if (p.kind === 'knowledge_item_ref') {
			out += `@kbi:${p.itemId}`;
			const next = normalized[i + 1];
			if (next && next.kind === 'text' && next.text.length > 0 && !/^\s/.test(next.text)) {
				out += ' ';
			}
			continue;
		}
		if (p.kind === 'model_mention_ref') {
			// info 模型提及 wire：空白分隔 token，与主进程 MODEL_MENTION_TOKEN_RE 口径一致；后缀按 effort→speed 规范顺序
			out += `@model:${withMentionModifiers(p.selector, { effort: p.effort, speed: p.speed })}`;
			const next = normalized[i + 1];
			if (next && next.kind === 'text' && next.text.length > 0 && !/^\s/.test(next.text)) {
				out += ' ';
			}
			continue;
		}
		if (p.kind === 'paste_ref') {
			out += pasteAttachmentWire(p.name);
			const next = normalized[i + 1];
			if (next && next.kind === 'text' && next.text.length > 0 && !/^\s/.test(next.text)) {
				out += ' ';
			}
			continue;
		}
		out += `@${p.relPath}`;
		const next = normalized[i + 1];
		if (next && next.kind === 'text' && next.text.length > 0 && !/^\s/.test(next.text)) {
			out += ' ';
		} else if (next && (next.kind === 'command' || next.kind === 'skill_invoke')) {
			out += ' ';
		}
	}
	return out;
}
