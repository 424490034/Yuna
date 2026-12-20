/** 富文本输入：内联文件 chip + @ 提及的 DOM 工具（contenteditable） */

import { fileTypeIconHtmlForRelPath, isRasterImageRelPath } from '../components/common/fileTypeIcons';
import {
	newSegmentId,
	normalizeComposerSegments,
	segmentsToWireText,
	skillInvocationWire,
	slashCommandWire,
	type ComposerFileSegmentSource,
	type ComposerImageMeta,
	type ComposerLineRange,
	type ComposerSegment,
	type SlashCommandToken,
} from '../utils/composerSegments';
import { STATIC_MENTION_DEFS } from './composerAtMention';
import { getSlashCommandTriggerAtCaret } from './composerSlashCommands';
import { URL_TOKEN_RE } from './composerUrlToken';
import { withMentionModifiers, type MentionEffort, type MentionSpeed } from './modelMentionModifiers';

const CHIP_CLASS = 'ref-inline-file-chip';
export const SLASH_CMD_CLASS = 'ref-inline-slash-chip';
export const SKILL_INVOKE_CLASS = 'ref-inline-skill-chip';
export const KB_BASE_CHIP_CLASS = 'ref-inline-kb-base-chip';
export const KB_ITEM_CHIP_CLASS = 'ref-inline-kb-item-chip';
export const MODEL_CHIP_CLASS = 'ref-inline-model-chip';
/** 粘贴附件 chip（VS Code 风格虚拟粘贴附件；wire 为 `#attachment:<name>`） */
export const PASTE_CHIP_CLASS = 'ref-inline-paste-chip';
/** 静态提及视觉 tag（Branch/Browser/Files/电脑操作；wire 仍为普通文本，仅展示形态 tag 化） */
export const STATIC_TAG_CLASS = 'ref-inline-static-tag';
/** DSH 插件引用与命令 chip；它们对触发器文本偏移是原子的。 */
export const DSH_REFERENCE_CHIP_CLASS = 'ref-inline-dsh-reference-chip';
export const DSH_COMMAND_CHIP_CLASS = 'ref-inline-dsh-command-chip';

/** 粘贴附件 chip 图标（剪贴板线稿，stroke=currentColor 继承 chip 色） */
const PASTE_CHIP_ICON_HTML =
	'<svg class="ref-inline-paste-chip-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<rect x="8" y="2" width="8" height="4" rx="1" />' +
	'<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />' +
	'</svg>';

/** 芯片图标（模型提及 chip 用，stroke=currentColor 继承 chip 色） */
const MODEL_CHIP_ICON_HTML =
	'<svg class="ref-inline-model-chip-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<rect x="6" y="6" width="12" height="12" rx="2" />' +
	'<path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2" />' +
	'</svg>';

/** 技能 chip 图标（sparkles 线稿，stroke=currentColor 继承 chip 紫色） */
const SKILL_CHIP_ICON_HTML =
	'<svg class="ref-inline-skill-chip-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<path d="M12 3L14.5 8.5L20 11L14.5 13.5L12 19L9.5 13.5L4 11L9.5 8.5Z" />' +
	'<path d="M5 3L5.5 4.5L7 5L5.5 5.5L5 7L4.5 5.5L3 5L4.5 4.5Z" />' +
	'<path d="M19 15L19.5 16.5L21 17L19.5 17.5L19 19L18.5 17.5L17 17L18.5 16.5Z" />' +
	'</svg>';

function fileBasename(path: string): string {
	const n = path.replace(/\\/g, '/');
	return n.split('/').pop() || n;
}

/** 用于 @ 检测：文本节点 + BR，跳过 chip 内部 */
export function domPlainPrefixForAt(root: HTMLElement): string {
	let s = '';
	const walk = (n: Node) => {
		if (n.nodeType === Node.TEXT_NODE) {
			s += n.textContent ?? '';
			return;
		}
		if (n.nodeType !== Node.ELEMENT_NODE) {
			return;
		}
		const e = n as HTMLElement;
		if (
			e.classList.contains(CHIP_CLASS) ||
			e.classList.contains(SLASH_CMD_CLASS) ||
			e.classList.contains(SKILL_INVOKE_CLASS) ||
			e.classList.contains(KB_BASE_CHIP_CLASS) ||
			e.classList.contains(KB_ITEM_CHIP_CLASS) ||
			e.classList.contains(MODEL_CHIP_CLASS) ||
			e.classList.contains(PASTE_CHIP_CLASS) ||
			e.classList.contains(STATIC_TAG_CLASS) ||
			e.classList.contains(DSH_REFERENCE_CHIP_CLASS) ||
			e.classList.contains(DSH_COMMAND_CHIP_CLASS)
		) {
			return;
		}
		if (e.tagName === 'BR') {
			s += '\n';
			return;
		}
		e.childNodes.forEach(walk);
	};
	root.childNodes.forEach(walk);
	return s;
}

export function textBeforeCaretForAt(root: HTMLElement): string {
	const sel = window.getSelection();
	if (!sel?.anchorNode || !root.contains(sel.anchorNode)) {
		return '';
	}
	const range = document.createRange();
	range.setStart(root, 0);
	range.setEnd(sel.anchorNode, sel.anchorOffset);
	const holder = document.createElement('div');
	holder.appendChild(range.cloneContents());
	return domPlainPrefixForAt(holder);
}

function normalizeCaretLikeRect(rect: DOMRect, lineHeightPx: number): DOMRect {
	if (rect.width === 0 && rect.height === 0) {
		return new DOMRect(rect.left, rect.top, 1, lineHeightPx);
	}
	return rect;
}

/**
 * @ 菜单锚点：优先用「当前 @ 查询」在 DOM 中的范围（与可见文字一致）；
 * 选区 getBoundingClientRect 在 contenteditable 里偶发不准，且窗口改高后若晚两帧才量会明显错位。
 *
 * 返回的 rect 会被 clamp 到容器的可视区域内——当富文本输入框自身有滚动时，
 * 光标的原始 DOMRect 可能超出输入框 visible bounds，导致 @ 菜单偏到奇怪的位置。
 */
export function getCaretRectFromRichRoot(root: HTMLElement): DOMRect | null {
	const lineH = Number.parseFloat(getComputedStyle(root).lineHeight) || 20;
	const mentionR = findAtMentionDomRange(root);
	let raw: DOMRect | null = null;
	if (mentionR) {
		raw = normalizeCaretLikeRect(mentionR.getBoundingClientRect(), lineH);
	} else {
		const sel = window.getSelection();
		if (!sel || sel.rangeCount === 0 || !root.contains(sel.anchorNode)) {
			return null;
		}
		const r = sel.getRangeAt(0).cloneRange();
		raw = normalizeCaretLikeRect(r.getBoundingClientRect(), lineH);
	}
	if (!raw) {
		return null;
	}
	// Clamp to container visible bounds
	return clampRectToContainer(raw, root);
}

/**
 * 将光标矩形限制在容器的可视区域内。
 * 当 contenteditable 有自身滚动时，光标可能落在 overflow 裁剪区外。
 */
function clampRectToContainer(rect: DOMRect, container: HTMLElement): DOMRect {
	const cb = container.getBoundingClientRect();
	const top = Math.max(rect.top, cb.top);
	const bottom = Math.min(rect.bottom, cb.bottom);
	const left = Math.max(rect.left, cb.left);
	const right = Math.min(rect.right, cb.right);
	// 如果光标完全在容器外（上/下溢出），返回容器边缘
	if (top >= bottom) {
		const clampedTop = rect.top < cb.top ? cb.top : cb.bottom - rect.height;
		return new DOMRect(left, clampedTop, Math.max(1, right - left), rect.height);
	}
	return new DOMRect(left, top, Math.max(1, right - left), Math.max(1, bottom - top));
}

/**
 * 按纯文本偏移区间（slice 坐标）在富文本根内定位 DOM Range。
 * 跳过 chip 类元素；BR 计 1 个偏移。started 未命中返回 null。
 */
export function findDomRangeForOffsets(root: HTMLElement, startOff: number, endOff: number): Range | null {
	let pos = 0;
	const range = document.createRange();
	let started = false;

	const walk = (n: Node): boolean => {
		if (n.nodeType === Node.TEXT_NODE) {
			const t = n as Text;
			const len = t.length;
			const next = pos + len;
			if (!started && startOff >= pos && startOff < next) {
				range.setStart(t, startOff - pos);
				started = true;
			}
			if (started && endOff >= pos && endOff <= next) {
				range.setEnd(t, endOff - pos);
				return true;
			}
			pos = next;
			return false;
		}
		if (n.nodeType !== Node.ELEMENT_NODE) {
			return false;
		}
		const e = n as HTMLElement;
		if (
			e.classList.contains(CHIP_CLASS) ||
			e.classList.contains(SLASH_CMD_CLASS) ||
			e.classList.contains(SKILL_INVOKE_CLASS) ||
			e.classList.contains(KB_BASE_CHIP_CLASS) ||
			e.classList.contains(KB_ITEM_CHIP_CLASS) ||
			e.classList.contains(MODEL_CHIP_CLASS) ||
			e.classList.contains(PASTE_CHIP_CLASS) ||
			e.classList.contains(STATIC_TAG_CLASS) ||
			e.classList.contains(DSH_REFERENCE_CHIP_CLASS) ||
			e.classList.contains(DSH_COMMAND_CHIP_CLASS)
		) {
			return false;
		}
		if (e.tagName === 'BR') {
			if (!started && startOff === pos) {
				range.setStartBefore(e);
				started = true;
			}
			if (started && endOff === pos) {
				range.setEndBefore(e);
				return true;
			}
			pos += 1;
			return false;
		}
		for (let i = 0; i < e.childNodes.length; i++) {
			if (walk(e.childNodes[i]!)) {
				return true;
			}
		}
		return false;
	};

	for (let i = 0; i < root.childNodes.length; i++) {
		if (walk(root.childNodes[i]!)) {
			return range;
		}
	}
	if (!started && startOff === 0 && endOff === 0) {
		range.setStart(root, 0);
		range.setEnd(root, 0);
		return range;
	}
	return started ? range : null;
}

export function findAtMentionDomRange(root: HTMLElement): Range | null {
	const slice = textBeforeCaretForAt(root);
	const match = slice.match(/(?:@|\uFF03)([^\s@\n\uFF03]*)$/);
	if (!match || match.index === undefined) {
		return null;
	}
	return findDomRangeForOffsets(root, match.index, slice.length);
}

/**
 * 定位光标前 internal-URL 令牌（`scheme://query`）的 DOM Range。
 * @param root 富文本根
 * @returns 令牌 Range；非 URL 令牌 null
 */
export function findUrlTokenDomRange(root: HTMLElement): Range | null {
	const slice = textBeforeCaretForAt(root);
	const match = URL_TOKEN_RE.exec(slice);
	if (!match) {
		return null;
	}
	const token = match[1];
	return findDomRangeForOffsets(root, slice.length - token.length, slice.length);
}

/**
 * 用选中候选替换光标前 internal-URL 令牌（非目录候选追加末尾空格）。
 * @param root 富文本根
 * @param insertText 插入值（含 scheme://）
 * @param h DOM 结构变更回调
 * @param isDirectory 目录候选（trailing `/`）时不追加空格，供级联补全续触
 */
export function applyUrlCompletionInsert(
	root: HTMLElement,
	insertText: string,
	h: FileChipDomHandlers,
	isDirectory = false,
): void {
	const r = findUrlTokenDomRange(root);
	if (!r) {
		return;
	}
	r.deleteContents();
	const t = isDirectory || insertText.endsWith(' ') ? insertText : `${insertText} `;
	const tn = document.createTextNode(t);
	r.insertNode(tn);
	const sel = window.getSelection();
	const nr = document.createRange();
	nr.setStartAfter(tn);
	nr.collapse(true);
	sel?.removeAllRanges();
	sel?.addRange(nr);
	h.onStructureChange();
}

/**
 * 定位光标前斜杠令牌的 DOM Range（可替换整段 token，含光标后余部）。
 * @param root 富文本根
 * @returns 令牌 Range；非斜杠令牌返回 null
 */
export function findSlashTokenDomRange(root: HTMLElement): Range | null {
	const before = textBeforeCaretForAt(root);
	const full = domPlainPrefixForAt(root);
	const trigger = getSlashCommandTriggerAtCaret(full, before.length);
	if (!trigger) {
		return null;
	}
	return findDomRangeForOffsets(root, trigger.start, trigger.end);
}

/**
 * 用 chip/文本替换光标前斜杠令牌，保留前后正文。
 * @param root 富文本根
 * @param build 构造替换节点
 * @param h DOM 结构变更回调
 */
export function applySlashTokenInsert(
	root: HTMLElement,
	build: () => Node,
	h: FileChipDomHandlers
): void {
	const range = findSlashTokenDomRange(root);
	if (!range) {
		return;
	}
	range.deleteContents();
	const node = build();
	range.insertNode(node);
	const sel = window.getSelection();
	const next = document.createRange();
	next.setStartAfter(node);
	next.collapse(true);
	sel?.removeAllRanges();
	sel?.addRange(next);
	h.onStructureChange();
}

/**
 * 用文本替换指定偏移区间（保留前后正文），供子命令补全等非斜杠 token 场景使用。
 * @param root 富文本根
 * @param start 起始偏移
 * @param end 结束偏移
 * @param text 替换文本
 * @param h DOM 结构变更回调
 */
export function applyComposerTextInsert(
	root: HTMLElement,
	start: number,
	end: number,
	text: string,
	h: FileChipDomHandlers
): void {
	const range = findDomRangeForOffsets(root, start, end);
	if (!range) {
		return;
	}
	range.deleteContents();
	const node = document.createTextNode(text);
	range.insertNode(node);
	const sel = window.getSelection();
	const next = document.createRange();
	next.setStartAfter(node);
	next.collapse(true);
	sel?.removeAllRanges();
	sel?.addRange(next);
	h.onStructureChange();
}

export type FileChipDomHandlers = {
	onPreview: (relPath: string, lineRange?: ComposerLineRange) => void;
	onStructureChange: () => void;
	/** 知识库 chip 删除时回调（用于同步 + 菜单选中集合；缺省仅做结构同步） */
	onKnowledgeChipRemove?: (kind: 'base' | 'item', id: string) => void;
	/** 粘贴附件 chip 点击/回车预览回调（浮层展示全文；缺省不响应） */
	onPastePreview?: (name: string, text: string, lines: number) => void;
	/** DSH 引用点击：由 owning source 决定是否预览；返回 true 表示已处理。 */
	onDshReferenceOpen?: (source: string, ref: string, appearance?: 'session' | 'file' | 'folder') => boolean;
};

function isBrNode(node: Node | null): node is HTMLBRElement {
	return !!node && node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).tagName === 'BR';
}

/** 创建一个文件 chip 所需的完整输入；上传身份随 DOM 往返但不改变展示。 */
export interface FileChipCreateInput {
	readonly relPath: string;
	readonly segId: string;
	readonly handlers: FileChipDomHandlers;
	readonly imageMeta?: ComposerImageMeta;
	readonly isDirectory?: boolean;
	readonly rootKey?: string;
	readonly lineRange?: ComposerLineRange;
	readonly label?: string;
	readonly source?: ComposerFileSegmentSource;
	readonly attachmentId?: string;
	readonly name?: string;
}

/** 创建文件 chip，并把真实上传来源和主进程附件身份写入稳定数据集。 */
export function createFileChipElement(input: FileChipCreateInput): HTMLElement {
	const {
		relPath, segId, handlers: h, imageMeta, isDirectory, rootKey, lineRange, label,
		source, attachmentId, name: attachmentName,
	} = input;
	const span = document.createElement('span');
	span.contentEditable = 'false';
	span.dataset.voidRel = relPath;
	span.dataset.segId = segId;
	// 仅真实上传附件写入身份，普通文件引用缺省时维持历史 DOM 形状。
	if (source !== undefined) {
		span.dataset.voidFileSource = source;
	}
	if (source === 'uploaded-attachment' && attachmentId) {
		span.dataset.voidAttachmentId = attachmentId;
	}
	if (attachmentName) {
		span.dataset.voidFileName = attachmentName;
	}
	// info 行范围快照随 chip 落 DOM（编辑器选区添加），回读 segments 时还原（无行范围缺省不写）
	if (lineRange) {
		span.dataset.voidLineStart = String(lineRange.startLine);
		span.dataset.voidLineEnd = String(lineRange.endLine);
	}
	// info 参考项目根键随 chip 落 DOM，回读 segments 时还原（主项目缺省不写）
	if (rootKey) {
		span.dataset.voidRootkey = rootKey;
	}
	// info 展示文案覆盖（终端快照等自定义标签）随 chip 落 DOM，回读 segments 时还原
	if (label) {
		span.dataset.voidLabel = label;
	}
	span.className = CHIP_CLASS;
	if (isDirectory) {
		span.classList.add('ref-inline-file-chip--dir');
		span.dataset.voidIsDir = '1';
	}
	if (isRasterImageRelPath(relPath)) {
		span.classList.add('ref-inline-file-chip--image');
	}
	if (imageMeta) {
		try {
			span.dataset.voidImageMeta = JSON.stringify(imageMeta);
		} catch {
			/* ignore serialization failure */
		}
	}
	span.setAttribute('role', 'button');
	span.setAttribute('tabindex', '0');
	span.title = label ? label : lineRange ? `${relPath}:${formatComposerLineRange(lineRange)}` : relPath;

	const ico = document.createElement('span');
	ico.className = 'ref-inline-file-chip-ico';
	ico.setAttribute('aria-hidden', 'true');
	ico.innerHTML = fileTypeIconHtmlForRelPath(relPath, isDirectory === true);

	const nameElement = document.createElement('span');
	nameElement.className = 'ref-inline-file-chip-name';
	// 展示文案覆盖优先，其次保留原始附件名，缺省展示路径文件名
	nameElement.textContent = label ?? attachmentName ?? fileBasename(relPath);

	// info 行号后缀（编辑器选区添加）：展示 `:27` / `:27-36`，与文件名同行内联
	const rangeLabel = lineRange ? document.createElement('span') : null;
	if (rangeLabel && lineRange) {
		rangeLabel.className = 'ref-inline-file-chip-range';
		rangeLabel.textContent = `:${formatComposerLineRange(lineRange)}`;
	}

	const btn = document.createElement('button');
	btn.type = 'button';
	btn.className = 'ref-inline-file-chip-x';
	btn.setAttribute('aria-label', '移除引用');
	btn.textContent = '×';
	btn.addEventListener('mousedown', (e) => e.preventDefault());
	btn.addEventListener('click', (e) => {
		e.preventDefault();
		e.stopPropagation();
		span.remove();
		h.onStructureChange();
	});

	span.addEventListener('mousedown', (e) => {
		if ((e.target as HTMLElement).closest('.ref-inline-file-chip-x')) {
			return;
		}
		e.preventDefault();
	});
	span.addEventListener('click', (e) => {
		if ((e.target as HTMLElement).closest('.ref-inline-file-chip-x')) {
			return;
		}
		e.preventDefault();
		e.stopPropagation();
		h.onPreview(relPath, lineRange);
	});
	span.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			h.onPreview(relPath, lineRange);
		}
	});

	span.appendChild(ico);
	span.appendChild(nameElement);
	if (rangeLabel) {
		span.appendChild(rangeLabel);
	}
	span.appendChild(btn);
	return span;
}

/** 行范围展示文案：单行 `27`，跨行 `27-36` */
export function formatComposerLineRange(range: ComposerLineRange): string {
	return range.startLine === range.endLine
		? String(range.startLine)
		: `${range.startLine}-${range.endLine}`;
}

/** 粘贴附件行数后缀展示：1 行 / N 行（chip DOM 无 i18n 上下文，与文件 chip 文案同风格） */
function pasteLinesLabel(lines: number): string {
	return lines === 1 ? '1 行' : `${lines} 行`;
}

/** 粘贴附件 chip：剪贴板图标 + 名称 + 行数后缀 + 删除按钮；点击预览全文 */
export function createPasteChipElement(
	segId: string,
	name: string,
	text: string,
	lines: number,
	h: FileChipDomHandlers
): HTMLElement {
	const span = document.createElement('span');
	span.contentEditable = 'false';
	span.dataset.segId = segId;
	span.dataset.voidPasteName = name;
	span.dataset.voidPasteText = text;
	span.dataset.voidPasteLines = String(lines);
	span.className = PASTE_CHIP_CLASS;
	span.setAttribute('role', 'button');
	span.setAttribute('tabindex', '0');
	span.title = `${name} · ${pasteLinesLabel(lines)}`;

	const ico = document.createElement('span');
	ico.className = 'ref-inline-paste-chip-ico';
	ico.setAttribute('aria-hidden', 'true');
	ico.innerHTML = PASTE_CHIP_ICON_HTML;

	const label = document.createElement('span');
	label.className = 'ref-inline-paste-chip-label';
	label.textContent = name;

	const rangeLabel = document.createElement('span');
	rangeLabel.className = 'ref-inline-paste-chip-lines';
	rangeLabel.textContent = pasteLinesLabel(lines);

	const btn = document.createElement('button');
	btn.type = 'button';
	btn.className = 'ref-inline-paste-chip-x';
	btn.setAttribute('aria-label', '移除粘贴文本');
	btn.textContent = '×';
	btn.addEventListener('mousedown', (e) => e.preventDefault());
	btn.addEventListener('click', (e) => {
		e.preventDefault();
		e.stopPropagation();
		span.remove();
		h.onStructureChange();
	});

	span.addEventListener('mousedown', (e) => {
		if ((e.target as HTMLElement).closest('.ref-inline-paste-chip-x')) {
			return;
		}
		e.preventDefault();
	});
	span.addEventListener('click', (e) => {
		if ((e.target as HTMLElement).closest('.ref-inline-paste-chip-x')) {
			return;
		}
		e.preventDefault();
		e.stopPropagation();
		h.onPastePreview?.(name, text, lines);
	});
	span.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			h.onPastePreview?.(name, text, lines);
		}
	});

	span.appendChild(ico);
	span.appendChild(label);
	span.appendChild(rangeLabel);
	span.appendChild(btn);
	return span;
}

/** 在光标处行内插入粘贴附件 chip（大文本粘贴转附件路径）：chip + 尾随空格，不强制换行 */
export function insertPasteChipAtCaret(
	root: HTMLElement,
	name: string,
	text: string,
	lines: number,
	segId: string,
	h: FileChipDomHandlers
): void {
	const sel = window.getSelection();
	let range: Range | null = null;
	if (sel && sel.rangeCount > 0) {
		const cur = sel.getRangeAt(0);
		if (root.contains(cur.startContainer)) {
			range = cur;
		}
	}
	if (!range) {
		placeCaretAtEndOfRichRoot(root);
		const sel2 = window.getSelection();
		if (sel2 && sel2.rangeCount > 0 && root.contains(sel2.getRangeAt(0).startContainer)) {
			range = sel2.getRangeAt(0);
		}
	}
	if (!range) {
		return;
	}
	const insertRange = range.cloneRange();
	insertRange.collapse(true);
	const chip = createPasteChipElement(segId, name, text, lines, h);
	insertRange.insertNode(chip);
	// info 与 @ 提及一致：chip 后补尾随空格，正文与引用在文本上天然分隔
	const pad = document.createTextNode(' ');
	chip.after(pad);
	root.focus();
	const nr = document.createRange();
	nr.setStartAfter(pad);
	nr.collapse(true);
	sel?.removeAllRanges();
	sel?.addRange(nr);
	h.onStructureChange();
}

/** 创建一个原子 DSH 引用 chip；source/ref 是提交序列化的所有权凭据。 */
export function createDshReferenceChipElement(
	segId: string,
	reference: { source: string; ref: string; label: string; appearance?: 'session' | 'file' | 'folder'; clipboardText: string },
	h: FileChipDomHandlers
): HTMLElement {
	const span = document.createElement('span');
	span.contentEditable = 'false';
	span.dataset.segId = segId;
	span.dataset.voidDshSource = reference.source;
	span.dataset.voidDshRef = reference.ref;
	span.dataset.voidDshLabel = reference.label;
	span.dataset.voidDshClipboard = reference.clipboardText;
	if (reference.appearance) span.dataset.voidDshAppearance = reference.appearance;
	span.className = DSH_REFERENCE_CHIP_CLASS;
	span.setAttribute('role', 'button');
	span.setAttribute('tabindex', '0');
	span.title = reference.label;
	const label = document.createElement('span');
	label.className = 'ref-inline-dsh-reference-chip-label';
	label.textContent = reference.label;
	span.appendChild(label);
	span.addEventListener('mousedown', (event) => event.preventDefault());
	span.addEventListener('click', (event) => {
		event.preventDefault();
		event.stopPropagation();
		h.onDshReferenceOpen?.(reference.source, reference.ref, reference.appearance);
	});
	span.addEventListener('keydown', (event) => {
		if (event.key !== 'Enter' && event.key !== ' ') return;
		event.preventDefault();
		h.onDshReferenceOpen?.(reference.source, reference.ref, reference.appearance);
	});
	return span;
}

/** 创建一个原子 DSH 命令 chip；运行期 CommandClaim 不写入 DOM。 */
export function createDshCommandChipElement(segId: string, name: string, token: string): HTMLElement {
	const span = document.createElement('span');
	span.contentEditable = 'false';
	span.dataset.segId = segId;
	span.dataset.voidDshClaimToken = token;
	span.dataset.voidDshClaimName = name;
	span.className = DSH_COMMAND_CHIP_CLASS;
	span.setAttribute('role', 'presentation');
	const label = document.createElement('span');
	label.className = 'ref-inline-dsh-command-chip-label';
	label.textContent = token;
	span.appendChild(label);
	span.addEventListener('mousedown', (event) => event.preventDefault());
	return span;
}

/** 用节点替换纯文本偏移区间，并让执行器通过 handler 同步回读。 */
export function replaceComposerTextRangeWithNode(
	root: HTMLElement,
	start: number,
	end: number,
	node: Node,
	h: FileChipDomHandlers
): boolean {
	const range = findDomRangeForOffsets(root, start, end);
	if (!range) return false;
	range.deleteContents();
	range.insertNode(node);
	// 引用后若紧跟正文，补一个分隔空格，避免后续 token 与正文粘连。
	if (node.nodeType === Node.ELEMENT_NODE) {
		const after = document.createRange();
		after.setStartAfter(node);
		after.setEnd(root, root.childNodes.length);
		const holder = document.createElement('div');
		holder.appendChild(after.cloneContents());
		const tail = domPlainPrefixForAt(holder);
		if (tail.length > 0 && !/^\s/u.test(tail)) node.parentNode?.insertBefore(document.createTextNode(' '), node.nextSibling);
	}
	const selection = window.getSelection();
	const caret = document.createRange();
	caret.setStartAfter(node.nextSibling ?? node);
	caret.collapse(true);
	selection?.removeAllRanges();
	selection?.addRange(caret);
	h.onStructureChange();
	return true;
}

/** 用普通文本替换偏移区间；continueEditing=false 时也保持可见分隔语义。 */
export function replaceComposerTextRangeWithText(
	root: HTMLElement,
	start: number,
	end: number,
	text: string,
	h: FileChipDomHandlers
): boolean {
	const range = findDomRangeForOffsets(root, start, end);
	if (!range) return false;
	range.deleteContents();
	const node = document.createTextNode(text);
	range.insertNode(node);
	const selection = window.getSelection();
	const caret = document.createRange();
	caret.setStartAfter(node);
	caret.collapse(true);
	selection?.removeAllRanges();
	selection?.addRange(caret);
	h.onStructureChange();
	return true;
}

export function createSlashCommandChipElement(
	segId: string,
	command: SlashCommandToken
): HTMLElement {
	const span = document.createElement('span');
	span.contentEditable = 'false';
	span.dataset.segId = segId;
	span.dataset.voidSlash = command;
	span.className = SLASH_CMD_CLASS;
	span.setAttribute('role', 'presentation');

	const label = document.createElement('span');
	label.className = 'ref-inline-slash-chip-label';
	label.textContent = slashCommandWire(command);

	// info 不设删除按钮（同技能 chip）：Backspace/Delete 像删文字一样整块删除
	span.addEventListener('mousedown', (e) => {
		e.preventDefault();
	});

	span.appendChild(label);
	return span;
}

export function createSkillInvokeChipElement(
	segId: string,
	slug: string,
	name: string
): HTMLElement {
	const span = document.createElement('span');
	span.contentEditable = 'false';
	span.dataset.segId = segId;
	span.dataset.voidSkill = slug;
	span.dataset.voidSkillName = name;
	span.className = SKILL_INVOKE_CLASS;
	span.setAttribute('role', 'presentation');
	span.title = name ? `${name} · ${skillInvocationWire(slug)}` : skillInvocationWire(slug);

	// info 技能图标：与文件 chip 同规格 ico 槽位，sparkles 线稿继承 chip 紫色
	const ico = document.createElement('span');
	ico.className = 'ref-inline-skill-chip-ico';
	ico.setAttribute('aria-hidden', 'true');
	ico.innerHTML = SKILL_CHIP_ICON_HTML;

	const label = document.createElement('span');
	label.className = 'ref-inline-skill-chip-label';
	label.textContent = name || skillInvocationWire(slug);

	// info 不设删除按钮：Backspace/Delete 像删文字一样整块删除（input → emitFromDom 同步 segments）
	span.addEventListener('mousedown', (e) => {
		e.preventDefault();
	});

	span.appendChild(ico);
	span.appendChild(label);
	return span;
}

/** 知识库 chip 图标（书本线稿，stroke=currentColor 继承 chip 色） */
const KB_CHIP_ICON_HTML =
	'<svg class="ref-inline-kb-chip-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />' +
	'<path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />' +
	'</svg>';

/** 知识库（整库）chip：书本图标 + 库名 + 删除按钮 */
export function createKnowledgeBaseChipElement(
	segId: string,
	baseId: number,
	name: string,
	h: FileChipDomHandlers
): HTMLElement {
	const span = document.createElement('span');
	span.contentEditable = 'false';
	span.dataset.segId = segId;
	span.dataset.voidKbBase = String(baseId);
	span.dataset.voidKbName = name;
	span.className = KB_BASE_CHIP_CLASS;
	span.setAttribute('role', 'button');
	span.setAttribute('tabindex', '0');
	span.title = name;

	const ico = document.createElement('span');
	ico.className = 'ref-inline-kb-chip-ico';
	ico.setAttribute('aria-hidden', 'true');
	ico.innerHTML = KB_CHIP_ICON_HTML;

	const label = document.createElement('span');
	label.className = 'ref-inline-kb-chip-label';
	label.textContent = name;

	const btn = document.createElement('button');
	btn.type = 'button';
	btn.className = 'ref-inline-kb-chip-x';
	btn.setAttribute('aria-label', '移除知识库引用');
	btn.textContent = '×';
	btn.addEventListener('mousedown', (e) => e.preventDefault());
	btn.addEventListener('click', (e) => {
		e.preventDefault();
		e.stopPropagation();
		span.remove();
		h.onKnowledgeChipRemove?.('base', String(baseId));
		h.onStructureChange();
	});

	span.addEventListener('mousedown', (e) => {
		if ((e.target as HTMLElement).closest('.ref-inline-kb-chip-x')) {
			return;
		}
		e.preventDefault();
	});

	span.appendChild(ico);
	span.appendChild(label);
	span.appendChild(btn);
	return span;
}

/** 知识库文档 chip：文件图标 + 文档名 + 删除按钮 */
export function createKnowledgeItemChipElement(
	segId: string,
	itemId: string,
	baseId: number,
	name: string,
	h: FileChipDomHandlers
): HTMLElement {
	const span = document.createElement('span');
	span.contentEditable = 'false';
	span.dataset.segId = segId;
	span.dataset.voidKbItem = itemId;
	span.dataset.voidKbBase = String(baseId);
	span.dataset.voidKbName = name;
	span.className = KB_ITEM_CHIP_CLASS;
	span.setAttribute('role', 'button');
	span.setAttribute('tabindex', '0');
	span.title = name;

	const ico = document.createElement('span');
	ico.className = 'ref-inline-kb-chip-ico';
	ico.setAttribute('aria-hidden', 'true');
	ico.innerHTML = fileTypeIconHtmlForRelPath(name, false);

	const label = document.createElement('span');
	label.className = 'ref-inline-kb-chip-label';
	label.textContent = name;

	const btn = document.createElement('button');
	btn.type = 'button';
	btn.className = 'ref-inline-kb-chip-x';
	btn.setAttribute('aria-label', '移除文档引用');
	btn.textContent = '×';
	btn.addEventListener('mousedown', (e) => e.preventDefault());
	btn.addEventListener('click', (e) => {
		e.preventDefault();
		e.stopPropagation();
		span.remove();
		h.onKnowledgeChipRemove?.('item', itemId);
		h.onStructureChange();
	});

	span.addEventListener('mousedown', (e) => {
		if ((e.target as HTMLElement).closest('.ref-inline-kb-chip-x')) {
			return;
		}
		e.preventDefault();
	});

	span.appendChild(ico);
	span.appendChild(label);
	span.appendChild(btn);
	return span;
}

/** 在光标处插入知识库 chip（替换 @查询词 范围）后把光标落到 chip 之后 */
function insertKnowledgeChipFromAtMention(root: HTMLElement, chip: HTMLElement, h: FileChipDomHandlers): void {
	const r = findAtMentionDomRange(root);
	if (!r) {
		return;
	}
	r.deleteContents();
	r.insertNode(chip);
	const pad = document.createTextNode(' ');
	chip.after(pad);
	const sel = window.getSelection();
	const nr = document.createRange();
	nr.setStartAfter(pad);
	nr.collapse(true);
	sel?.removeAllRanges();
	sel?.addRange(nr);
	h.onStructureChange();
}

/** @ 选中知识库（整库）后插入内联 chip */
export function applyKnowledgeBaseChipFromAtMention(
	root: HTMLElement,
	baseId: number,
	name: string,
	segId: string,
	h: FileChipDomHandlers
): void {
	insertKnowledgeChipFromAtMention(root, createKnowledgeBaseChipElement(segId, baseId, name, h), h);
}

/** 模型/辅助角色提及 chip 的后缀修饰（effort / speed 均可缺省） */
export interface ModelMentionChipModifiers {
	/** 思考档位 */
	effort?: MentionEffort;
	/** 服务等级速度 */
	speed?: MentionSpeed;
}

/** 模型/辅助角色提及 chip：芯片图标 + 模型名 + 删除按钮（Backspace 整块删除兜底；name 缺省展示 selector） */
export function createModelMentionChipElement(
	segId: string,
	selector: string,
	name: string,
	h: FileChipDomHandlers,
	modifiers: ModelMentionChipModifiers = {}
): HTMLElement {
	const displayName = name.trim() || selector;
	// info 后缀标签：名称后追加 · effort / · speed（仅展示，wire 由 dataset 承载）
	let displayLabel = displayName;
	if (modifiers.effort) displayLabel += ` · ${modifiers.effort}`;
	if (modifiers.speed) displayLabel += ` · ${modifiers.speed}`;
	const wireSelector = withMentionModifiers(selector, {
		effort: modifiers.effort,
		speed: modifiers.speed,
	});
	const span = document.createElement('span');
	span.contentEditable = 'false';
	span.dataset.segId = segId;
	span.dataset.voidModelSelector = selector;
	span.dataset.voidModelName = displayName;
	if (modifiers.effort) span.dataset.voidModelEffort = modifiers.effort;
	if (modifiers.speed) span.dataset.voidModelSpeed = modifiers.speed;
	span.className = MODEL_CHIP_CLASS;
	span.setAttribute('role', 'button');
	span.setAttribute('tabindex', '0');
	span.title = `${displayLabel} · @model:${wireSelector}`;

	const ico = document.createElement('span');
	ico.className = 'ref-inline-model-chip-ico';
	ico.setAttribute('aria-hidden', 'true');
	ico.innerHTML = MODEL_CHIP_ICON_HTML;

	const label = document.createElement('span');
	label.className = 'ref-inline-model-chip-label';
	label.textContent = displayLabel;

	const btn = document.createElement('button');
	btn.type = 'button';
	btn.className = 'ref-inline-model-chip-x';
	btn.setAttribute('aria-label', '移除模型提及');
	btn.textContent = '×';
	btn.addEventListener('mousedown', (e) => e.preventDefault());
	btn.addEventListener('click', (e) => {
		e.preventDefault();
		e.stopPropagation();
		span.remove();
		h.onStructureChange();
	});

	span.addEventListener('mousedown', (e) => {
		if ((e.target as HTMLElement).closest('.ref-inline-model-chip-x')) {
			return;
		}
		e.preventDefault();
	});

	span.appendChild(ico);
	span.appendChild(label);
	span.appendChild(btn);
	return span;
}

/** @ 选中模型/辅助角色后插入模型提及 chip（替换 @查询词 范围） */
export function applyModelMentionChipFromAtMention(
	root: HTMLElement,
	selector: string,
	name: string,
	segId: string,
	h: FileChipDomHandlers,
	modifiers: ModelMentionChipModifiers = {}
): void {
	insertKnowledgeChipFromAtMention(root, createModelMentionChipElement(segId, selector, name, h, modifiers), h);
}

/** 静态提及 tag 元素：展示 label，wire token 存于 dataset（不额外渲染裸 token） */
function createStaticTagElement(token: string, label: string): HTMLSpanElement {
	const span = document.createElement('span');
	span.contentEditable = 'false';
	span.className = STATIC_TAG_CLASS;
	span.setAttribute('role', 'presentation');
	span.dataset.voidStaticToken = token;
	span.title = token;
	span.textContent = label;
	return span;
}

/** 静态提及 token → 展示 label（粘贴还原用；与菜单定义同口径） */
const STATIC_TAG_LABELS: Record<string, string> = Object.fromEntries(
	Object.values(STATIC_MENTION_DEFS).map((item) => [item.token, item.label])
);

/**
 * 静态提及 token 的右边界（避免把 @Branchx / @Files.md / @Branch/feature 误判为 tag）。
 * 不把 `.` 与 `/` 计入边界，防止邮箱域名、文件路径被拆成 tag。
 */
const STATIC_TAG_PASTE_BOUNDARY = '\\s,，。;；:：!?！？、()（）\\[\\]【】"\'“”';

/** 静态提及 token 匹配：左侧必须是行首或非单词/非 @ 字符，右侧必须是边界 */
function buildStaticTagRegex(): RegExp {
	const tokenPattern = Object.values(STATIC_MENTION_DEFS)
		.map((item) => escapeRegExp(item.token))
		.join('|');
	return new RegExp(`(^|[^\\w@])(${tokenPattern})(?=$|[${STATIC_TAG_PASTE_BOUNDARY}])`, 'g');
}

/**
 * 静态提及视觉 tag（Branch/Browser/Files/电脑操作）：展示形态 tag 化，wire 语义不变——
 * 发送文本仍是普通 `@Branch` 等 token，主进程无结构化消费；受控写回/粘贴按 token 重建 tag。
 * @param trailingText 可选上下文文本（如 @Browser 的页面标题/URL），紧跟 tag 后渲染并计入 wire
 */
export function applyStaticTagInsert(
	root: HTMLElement,
	label: string,
	insertText: string,
	h: FileChipDomHandlers,
	trailingText = ''
): void {
	const token = insertText.trim();
	const span = createStaticTagElement(token, label);

	// info 有 @ 查询范围时替换查询词；无范围（程序化插入）退化为末尾追加
	const r = findAtMentionDomRange(root);
	if (r) {
		r.deleteContents();
		r.insertNode(span);
	} else {
		root.appendChild(span);
	}
	const pad = document.createTextNode(' ');
	span.after(pad);
	let caretNode: Node = pad;
	if (trailingText) {
		const ctx = document.createTextNode(trailingText);
		pad.after(ctx);
		caretNode = ctx;
	}
	const sel = window.getSelection();
	const nr = document.createRange();
	nr.setStartAfter(caretNode);
	nr.collapse(true);
	sel?.removeAllRanges();
	sel?.addRange(nr);
	h.onStructureChange();
}

/** @ 选中知识库文档后插入内联 chip */
export function applyKnowledgeItemChipFromAtMention(
	root: HTMLElement,
	itemId: string,
	baseId: number,
	name: string,
	segId: string,
	h: FileChipDomHandlers
): void {
	insertKnowledgeChipFromAtMention(root, createKnowledgeItemChipElement(segId, itemId, baseId, name, h), h);
}

/** 在输入框末尾追加知识库 chip（+ 菜单选中时同步；已存在同库 chip 时跳过） */
export function insertKnowledgeBaseChipAtEnd(
	root: HTMLElement,
	baseId: number,
	name: string,
	segId: string,
	h: FileChipDomHandlers
): boolean {
	const exists = Array.from(root.querySelectorAll<HTMLElement>(`.${KB_BASE_CHIP_CLASS}`)).some(
		(el) => el.dataset.voidKbBase === String(baseId)
	);
	if (exists) {
		return false;
	}
	root.appendChild(createKnowledgeBaseChipElement(segId, baseId, name, h));
	root.appendChild(document.createTextNode(' '));
	h.onStructureChange();
	return true;
}

/** 从输入框移除指定知识库 chip（+ 菜单取消选中时同步；返回是否发生移除） */
export function removeKnowledgeBaseChip(root: HTMLElement, baseId: number): boolean {
	let removed = false;
	root.querySelectorAll<HTMLElement>(`.${KB_BASE_CHIP_CLASS}`).forEach((el) => {
		if (el.dataset.voidKbBase === String(baseId)) {
			el.remove();
			removed = true;
		}
	});
	return removed;
}

export function applyFileChipFromAtMention(root: HTMLElement, relPath: string, segId: string, h: FileChipDomHandlers, imageMeta?: ComposerImageMeta, rootKey?: string): void {
	const r = findAtMentionDomRange(root);
	if (!r) {
		return;
	}
	r.deleteContents();
	const chip = createFileChipElement({ relPath, segId, handlers: h, imageMeta, rootKey });
	r.insertNode(chip);
	/* 与常见 IM/IDE 一致：选完 @ 文件后插入尾随空格，正文与引用在文本上天然分隔 */
	const pad = document.createTextNode(' ');
	chip.after(pad);
	const sel = window.getSelection();
	const nr = document.createRange();
	nr.setStartAfter(pad);
	nr.collapse(true);
	sel?.removeAllRanges();
	sel?.addRange(nr);
	h.onStructureChange();
}

/** @ 选中文件夹后插入内联 chip（目录样式；根目录 rel 为 '.'） */
export function applyFolderChipFromAtMention(
	root: HTMLElement,
	relPath: string,
	segId: string,
	h: FileChipDomHandlers,
	rootKey?: string,
	label?: string
): void {
	const r = findAtMentionDomRange(root);
	if (!r) {
		return;
	}
	r.deleteContents();
	const chip = createFileChipElement({ relPath, segId, handlers: h, isDirectory: true, rootKey, label });
	r.insertNode(chip);
	/* 与文件 chip 一致：选完 @ 文件夹后插入尾随空格，正文与引用天然分隔 */
	const pad = document.createTextNode(' ');
	chip.after(pad);
	const sel = window.getSelection();
	const nr = document.createRange();
	nr.setStartAfter(pad);
	nr.collapse(true);
	sel?.removeAllRanges();
	sel?.addRange(nr);
	h.onStructureChange();
}

/** 在光标处插入文件 chip 的输入；root 为当期编辑区。 */
export interface InsertFileChipInput extends FileChipCreateInput {
	readonly root: HTMLElement;
}

/** 在光标处插入文件 chip（拖放/粘贴附件），行为与 @ 选文件后的 chip 一致。 */
export function insertFileChipAtCaret(input: InsertFileChipInput): void {
	const { root, handlers: h } = input;
	const sel = window.getSelection();
	if (!sel || sel.rangeCount === 0 || !root.contains(sel.anchorNode)) {
		placeCaretAtEndOfRichRoot(root);
	}
	const sel2 = window.getSelection();
	if (!sel2 || sel2.rangeCount === 0 || !root.contains(sel2.anchorNode)) {
		return;
	}
	const range = sel2.getRangeAt(0).cloneRange();
	range.deleteContents();
	const chip = createFileChipElement({ ...input, handlers: input.handlers });
	range.insertNode(chip);
	const prev = chip.previousSibling;
	const next = chip.nextSibling;
	if (prev && !isBrNode(prev)) {
		chip.before(document.createElement('br'));
	}
	const postBreak = document.createElement('br');
	if (next && isBrNode(next)) {
		next.replaceWith(postBreak);
	} else {
		chip.after(postBreak);
	}
	const nr = document.createRange();
	nr.setStartAfter(postBreak);
	nr.collapse(true);
	sel2.removeAllRanges();
	sel2.addRange(nr);
	h.onStructureChange();
}

/**
 * 「添加到对话」光标感知数据源（模块级单例）：
 * 记录最后聚焦的富文本输入框与其光标快照。右键菜单/菜单项点击会让 composer
 * 失焦甚至清掉选区（activeElement 与 selection 均不可靠），必须靠聚焦期快照。
 */
let lastFocusedRich: { root: HTMLElement; range: Range | null } | null = null;
let richFocusTrackingInstalled = false;

/** 读取 root 内当前光标 Range（不在 root 内返回 null） */
function currentRangeIn(root: HTMLElement): Range | null {
	const sel = window.getSelection();
	if (!sel || sel.rangeCount === 0) {
		return null;
	}
	const r = sel.getRangeAt(0);
	return root.contains(r.startContainer) ? r.cloneRange() : null;
}

/** 安装全局跟踪（幂等）：selectionchange 跟手更新快照；聚焦其他可输入元素时清除记录 */
export function installRichFocusTracking(): void {
	if (richFocusTrackingInstalled || typeof document === 'undefined') {
		return;
	}
	richFocusTrackingInstalled = true;
	document.addEventListener('selectionchange', () => {
		const active = document.activeElement;
		if (
			lastFocusedRich &&
			active instanceof HTMLElement &&
			active === lastFocusedRich.root
		) {
			lastFocusedRich.range = currentRangeIn(lastFocusedRich.root);
		}
	});
	document.addEventListener('focusin', (e) => {
		const t = e.target as HTMLElement | null;
		if (!t || !lastFocusedRich) {
			return;
		}
		// info 聚焦到其他可输入元素（input/textarea/别的 contenteditable）视为离开编辑器；
		// info 聚焦到按钮等不可输入元素（右键菜单项）不清除，快照保留供插入使用
		const isOtherTextInput =
			t instanceof HTMLInputElement ||
			t instanceof HTMLTextAreaElement ||
			(t.isContentEditable && t !== lastFocusedRich.root);
		if (isOtherTextInput) {
			lastFocusedRich = null;
		}
	});
}

/** 标记某富文本输入框获得焦点（ComposerRichInput onFocus 调用） */
export function markRichRootFocused(root: HTMLElement): void {
	lastFocusedRich = { root, range: currentRangeIn(root) };
}

/**
 * 取「添加到对话」应使用的插入光标：
 * live=当前 selection 仍在该 root 内（右键未清场）；否则回落失焦前快照。
 * 快照的 DOM 引用已随重渲染失效（root 不再包含其容器）时返回 null，由调用方回落追加末尾
 */
export function getComposerCaretSnapshot(root: HTMLElement): Range | null {
	const live = currentRangeIn(root);
	if (live) {
		return live;
	}
	if (lastFocusedRich && lastFocusedRich.root === root) {
		const snap = lastFocusedRich.range;
		if (snap && root.contains(snap.startContainer)) {
			return snap;
		}
	}
	return null;
}

/**
 * 在光标处行内插入文件/目录引用 chip（「添加到对话」光标感知路径）：
 * 与 @ 提及选文件后的行内语义一致（chip + 尾随空格，不强制换行）；
 * presetRange 为失焦前快照（composer 已失焦时由调用方传入）；
 * 无可用光标时返回 false，由调用方回落追加末尾默认行为
 */
export function insertInlineChipReferenceAtCaret(
	root: HTMLElement,
	relPath: string,
	segId: string,
	h: FileChipDomHandlers,
	isDirectory?: boolean,
	presetRange?: Range | null,
	rootKey?: string,
	lineRange?: ComposerLineRange,
	label?: string
): boolean {
	const sel = window.getSelection();
	if (!sel) {
		return false;
	}
	let range: Range;
	if (presetRange) {
		range = presetRange;
	} else {
		if (sel.rangeCount === 0) {
			return false;
		}
		const cur = sel.getRangeAt(0);
		if (!root.contains(cur.startContainer)) {
			return false;
		}
		range = cur;
	}
	const insertRange = range.cloneRange();
	insertRange.collapse(true);
	const chip = createFileChipElement({ relPath, segId, handlers: h, isDirectory, rootKey, lineRange, label });
	insertRange.insertNode(chip);
	// info 与 @ 提及一致：chip 后补尾随空格，正文与引用在文本上天然分隔
	const pad = document.createTextNode(' ');
	chip.after(pad);
	// info 失焦插入后恢复编辑器焦点并把光标落到 chip 之后，用户可无缝继续输入
	root.focus();
	const nr = document.createRange();
	nr.setStartAfter(pad);
	nr.collapse(true);
	sel.removeAllRanges();
	sel.addRange(nr);
	h.onStructureChange();
	return true;
}

/** 将当前 @查询 替换为静态提及文本（如 @Branch） */
export function applyStaticMentionInsert(root: HTMLElement, insertText: string, h: FileChipDomHandlers): void {
	const r = findAtMentionDomRange(root);
	if (!r) {
		return;
	}
	r.deleteContents();
	const t = insertText.endsWith(' ') ? insertText : `${insertText} `;
	const tn = document.createTextNode(t);
	r.insertNode(tn);
	const sel = window.getSelection();
	const nr = document.createRange();
	nr.setStartAfter(tn);
	nr.collapse(true);
	sel?.removeAllRanges();
	sel?.addRange(nr);
	h.onStructureChange();
}

/** 转义正则元字符（静态 token 拼接匹配用） */
function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 把纯文本写入父节点：换行转 `<br>`，静态提及 token 还原为视觉 tag。
 * 返回最后写入的节点（用于光标定位）。
 */
function appendTextWithStaticTags(parent: Node, text: string): Node | null {
	const re = buildStaticTagRegex();
	let last: Node | null = null;
	const appendText = (raw: string) => {
		const lines = raw.replace(/\r\n?/g, '\n').split('\n');
		for (let i = 0; i < lines.length; i++) {
			if (i > 0) {
				last = parent.appendChild(document.createElement('br'));
			}
			const line = lines[i]!;
			if (line.length > 0) {
				last = parent.appendChild(document.createTextNode(line));
			}
		}
	};
	let cursor = 0;
	let match: RegExpExecArray | null;
	while ((match = re.exec(text))) {
		const prefix = match[1] ?? '';
		const token = match[2]!;
		const tokenIndex = match.index + prefix.length;
		appendText(text.slice(cursor, tokenIndex));
		last = parent.appendChild(createStaticTagElement(token, STATIC_TAG_LABELS[token] ?? token));
		cursor = tokenIndex + token.length;
	}
	appendText(text.slice(cursor));
	return last;
}

/**
 * 在光标处插入纯文本，并把可识别的静态提及 token 还原为视觉 tag。
 * 剪贴板 wire 里只有 `@Branch` / `@Browser` / `@Files` / `@电脑操作` 普通文本，
 * 粘贴时按边界识别后重建 tag；其余内容保持纯文本。
 */
export function insertPlainTextWithStaticTagsAtCaret(root: HTMLElement, text: string): void {
	const sel = window.getSelection();
	let target: Range | null = null;
	if (sel && sel.rangeCount > 0) {
		const cur = sel.getRangeAt(0);
		if (root.contains(cur.startContainer)) {
			target = cur;
		}
	}
	if (!target) {
		target = document.createRange();
		target.selectNodeContents(root);
		target.collapse(false);
	}
	target.deleteContents();
	target.collapse(true);

	const frag = document.createDocumentFragment();
	const last = appendTextWithStaticTags(frag, text);
	target.insertNode(frag);
	root.focus();
	if (!sel) {
		return;
	}
	const caret = document.createRange();
	if (last) {
		caret.setStartAfter(last);
	} else {
		caret.selectNodeContents(root);
		caret.collapse(false);
	}
	caret.collapse(true);
	sel.removeAllRanges();
	sel.addRange(caret);
}

function mergeAdjacentTextSeg(segments: ComposerSegment[]): ComposerSegment[] {
	const m: ComposerSegment[] = [];
	for (const s of segments) {
		if (s.kind === 'text' && s.text === '') {
			continue;
		}
		const last = m[m.length - 1];
		if (s.kind === 'text' && last?.kind === 'text') {
			last.text += s.text;
		} else {
			m.push(s);
		}
	}
	return m;
}

export function readSegmentsFromRoot(root: HTMLElement): ComposerSegment[] {
	const out: ComposerSegment[] = [];
	let textBuf = '';
	const flush = () => {
		if (textBuf) {
			out.push({ id: newSegmentId(), kind: 'text', text: textBuf });
			textBuf = '';
		}
	};

	const walk = (n: Node) => {
		if (n.nodeType === Node.TEXT_NODE) {
			textBuf += n.textContent ?? '';
			return;
		}
		if (n.nodeType !== Node.ELEMENT_NODE) {
			return;
		}
		const e = n as HTMLElement;
		if (e.classList.contains(DSH_REFERENCE_CHIP_CLASS) && e.dataset.voidDshSource && e.dataset.voidDshRef) {
			flush();
			const appearance = e.dataset.voidDshAppearance;
			out.push({
				id: e.dataset.segId || newSegmentId(), kind: 'dsh_reference',
				source: e.dataset.voidDshSource, ref: e.dataset.voidDshRef,
				label: e.dataset.voidDshLabel || e.dataset.voidDshRef,
				clipboardText: e.dataset.voidDshClipboard || e.dataset.voidDshRef,
				...(appearance === 'session' || appearance === 'file' || appearance === 'folder' ? { appearance } : {}),
			});
			return;
		}
		if (e.classList.contains(DSH_COMMAND_CHIP_CLASS) && e.dataset.voidDshClaimToken) {
			flush();
			out.push({
				id: e.dataset.segId || newSegmentId(), kind: 'dsh_command',
				name: e.dataset.voidDshClaimName || e.dataset.voidDshClaimToken,
				token: e.dataset.voidDshClaimToken,
			});
			return;
		}
		if (e.classList.contains(SLASH_CMD_CLASS) && e.dataset.voidSlash) {
			flush();
			out.push({
				id: e.dataset.segId || newSegmentId(),
				kind: 'command',
				command: e.dataset.voidSlash,
			});
			return;
		}
		if (e.classList.contains(SKILL_INVOKE_CLASS) && e.dataset.voidSkill) {
			flush();
			out.push({
				id: e.dataset.segId || newSegmentId(),
				kind: 'skill',
				slug: e.dataset.voidSkill,
				name: e.dataset.voidSkillName || e.dataset.voidSkill,
			});
			return;
		}
		if (e.classList.contains(KB_BASE_CHIP_CLASS) && e.dataset.voidKbBase) {
			flush();
			const baseId = Number(e.dataset.voidKbBase);
			if (Number.isInteger(baseId)) {
				out.push({
					id: e.dataset.segId || newSegmentId(),
					kind: 'knowledge_base',
					baseId,
					name: e.dataset.voidKbName || `#${baseId}`,
				});
			}
			return;
		}
		if (e.classList.contains(KB_ITEM_CHIP_CLASS) && e.dataset.voidKbItem) {
			flush();
			const baseId = Number(e.dataset.voidKbBase);
			out.push({
				id: e.dataset.segId || newSegmentId(),
				kind: 'knowledge_item',
				itemId: e.dataset.voidKbItem,
				baseId: Number.isInteger(baseId) ? baseId : 0,
				name: e.dataset.voidKbName || e.dataset.voidKbItem,
			});
			return;
		}
		if (e.classList.contains(MODEL_CHIP_CLASS) && e.dataset.voidModelSelector) {
			flush();
			const effort = e.dataset.voidModelEffort;
			const speed = e.dataset.voidModelSpeed;
			out.push({
				id: e.dataset.segId || newSegmentId(),
				kind: 'model_mention',
				selector: e.dataset.voidModelSelector,
				name: e.dataset.voidModelName || e.dataset.voidModelSelector,
				...(effort ? { effort: effort as MentionEffort } : {}),
				...(speed ? { speed: speed as MentionSpeed } : {}),
			});
			return;
		}
		if (e.classList.contains(PASTE_CHIP_CLASS) && e.dataset.voidPasteName) {
			flush();
			const chipLines = Number.parseInt(e.dataset.voidPasteLines ?? '', 10);
			out.push({
				id: e.dataset.segId || newSegmentId(),
				kind: 'paste',
				name: e.dataset.voidPasteName,
				text: e.dataset.voidPasteText ?? '',
				lines: Number.isFinite(chipLines) && chipLines >= 0 ? chipLines : 0,
			});
			return;
		}
		if (e.classList.contains(STATIC_TAG_CLASS)) {
			// info 静态提及视觉 tag：展示文本不进段，wire token 由 dataset 承载
			flush();
			const token = (e.dataset.voidStaticToken ?? '').trim();
			if (token) {
				out.push({ id: newSegmentId(), kind: 'text', text: token });
			}
			return;
		}
		if (e.classList.contains(CHIP_CLASS) && e.dataset.voidRel) {
			flush();
			let imageMeta: ComposerImageMeta | undefined;
			const metaRaw = e.dataset.voidImageMeta;
			if (metaRaw) {
				try {
					const parsed = JSON.parse(metaRaw) as Partial<ComposerImageMeta>;
					if (
						typeof parsed?.mimeType === 'string' &&
						typeof parsed?.sizeBytes === 'number' &&
						typeof parsed?.width === 'number' &&
						typeof parsed?.height === 'number' &&
						typeof parsed?.sha256 === 'string'
					) {
						imageMeta = {
							mimeType: parsed.mimeType,
							sizeBytes: parsed.sizeBytes,
							width: parsed.width,
							height: parsed.height,
							sha256: parsed.sha256,
						};
					}
				} catch {
					/* ignore malformed */
				}
			}
			const isDirChip = e.dataset.voidIsDir === '1';
			// info 回读参考项目根键，还原 segment 归属（主项目未写该 attr）
			const chipRootKey = e.dataset.voidRootkey;
			// info 回读展示文案覆盖（终端快照标签），还原 chip 标签
			const chipLabel = e.dataset.voidLabel;
			// info 回读行范围快照（编辑器选区添加）：start 为 >=1 整数才还原，end 缺省/越界回落 start
			const chipLineStart = Number.parseInt(e.dataset.voidLineStart ?? '', 10);
			const chipLineEnd = Number.parseInt(e.dataset.voidLineEnd ?? '', 10);
			const chipLineRange =
				Number.isFinite(chipLineStart) && chipLineStart >= 1
					? {
							startLine: chipLineStart,
							endLine: Number.isFinite(chipLineEnd) && chipLineEnd >= chipLineStart ? chipLineEnd : chipLineStart,
						}
					: null;
			const source = e.dataset.voidFileSource === 'uploaded-attachment'
				? 'uploaded-attachment' as const
				: e.dataset.voidFileSource === 'workspace-reference' ? 'workspace-reference' as const : undefined;
			const attachmentId = source === 'uploaded-attachment' ? e.dataset.voidAttachmentId : undefined;
			const fileName = e.dataset.voidFileName;
			const seg: ComposerSegment = {
				id: e.dataset.segId || newSegmentId(), kind: 'file', path: e.dataset.voidRel,
				...(imageMeta ? { imageMeta } : {}),
				...(isDirChip ? { isDirectory: true } : {}),
				...(chipLineRange ? { startLine: chipLineRange.startLine, endLine: chipLineRange.endLine } : {}),
				...(chipRootKey ? { rootKey: chipRootKey } : {}),
				...(chipLabel ? { label: chipLabel } : {}),
				...(source ? { source } : {}),
				...(attachmentId ? { attachmentId } : {}),
				...(fileName ? { name: fileName } : {}),
			};
			out.push(seg);
			return;
		}
		if (e.tagName === 'BR') {
			textBuf += '\n';
			return;
		}
		e.childNodes.forEach(walk);
	};

	root.childNodes.forEach(walk);
	flush();
	// 归一化：chip 前后用于占位的 <br> 会读成「仅含换行」的文本段，
	// 该段会让已发送气泡首行落空（首行 clamp 后整条只剩省略号），此处统一丢弃
	return normalizeComposerSegments(mergeAdjacentTextSeg(out));
}

/**
 * 将富文本输入框中的选区序列化为 wire 文本（含 chip 的引用 token）。
 *
 * 浏览器原生复制只拷贝选区内的 DOM 文本：chip 是 `contenteditable=false` 元素，
 * 复制会丢失或被截断（只剩展示名、甚至含删除按钮「×」），无法粘贴回完整内容。
 * 这里把选区克隆为片段后复用 `readSegmentsFromRoot` → `segmentsToWireText` 还原为 wire
 * （`@相对路径` / `./skill` / `/command` / `@kb:<id>`），保证「全选 / 部分选择」复制都完整。
 * @param root 富文本输入框根元素（选区须位于其内）
 * @param range 当前选区 Range
 * @returns wire 文本；选区不在 root 内或无有效内容时返回空串
 */
export function serializeComposerSelectionToWire(root: HTMLElement, range: Range): string {
	if (!root.contains(range.commonAncestorContainer)) {
		return '';
	}
	const holder = document.createElement('div');
	holder.appendChild(range.cloneContents());
	return segmentsToWireText(readSegmentsFromRoot(holder));
}

export function placeCaretAtEndOfRichRoot(root: HTMLElement): void {
	const sel = window.getSelection();
	if (!sel) {
		return;
	}
	const r = document.createRange();
	r.selectNodeContents(root);
	r.collapse(false);
	sel.removeAllRanges();
	sel.addRange(r);
}

/** 光标定位到 root 内容开头（历史 ↑ 导航后定位行首，保证连续 ↑ 继续切换） */
export function placeCaretAtStartOfRichRoot(root: HTMLElement): void {
	const sel = window.getSelection();
	if (!sel) {
		return;
	}
	const r = document.createRange();
	r.selectNodeContents(root);
	r.collapse(true);
	sel.removeAllRanges();
	sel.addRange(r);
}

/**
 * 将光标放在首个 `/create-skill` chip 之后（便于在 chip 后输入）。
 * contenteditable 下 `selectNodeContents` + `collapse(false)` 在仅有 `contentEditable=false` 的 chip 时，
 * 部分浏览器会把选区落在 chip 之前。
 */
export function placeCaretAfterFirstSlashChipElseEnd(root: HTMLElement): void {
	const sel = window.getSelection();
	if (!sel) {
		return;
	}
	let chip: HTMLElement | null = null;
	for (let n = root.firstChild; n; n = n.nextSibling) {
		if (n.nodeType === Node.ELEMENT_NODE) {
			const el = n as HTMLElement;
			if (el.classList.contains(SLASH_CMD_CLASS)) {
				chip = el;
				break;
			}
		}
	}
	const r = document.createRange();
	if (chip) {
		r.setStartAfter(chip);
		r.collapse(true);
	} else {
		r.selectNodeContents(root);
		r.collapse(false);
	}
	sel.removeAllRanges();
	sel.addRange(r);
}

export function writeSegmentsToRoot(
	root: HTMLElement,
	segments: import('./composerSegments').ComposerSegment[],
	h: FileChipDomHandlers
): void {
	root.innerHTML = '';
	for (const s of segments) {
		if (s.kind === 'text') {
			// info 受控写回时同步还原静态提及 tag，避免草稿/编辑重发退化为裸 token
			appendTextWithStaticTags(root, s.text);
		} else if (s.kind === 'command') {
			root.appendChild(createSlashCommandChipElement(s.id, s.command));
		} else if (s.kind === 'skill') {
			root.appendChild(createSkillInvokeChipElement(s.id, s.slug, s.name));
		} else if (s.kind === 'knowledge_base') {
			root.appendChild(createKnowledgeBaseChipElement(s.id, s.baseId, s.name, h));
		} else if (s.kind === 'knowledge_item') {
			root.appendChild(createKnowledgeItemChipElement(s.id, s.itemId, s.baseId, s.name, h));
		} else if (s.kind === 'model_mention') {
			root.appendChild(
				createModelMentionChipElement(s.id, s.selector, s.name ?? '', h, {
					effort: s.effort,
					speed: s.speed,
				})
			);
		} else if (s.kind === 'paste') {
			root.appendChild(createPasteChipElement(s.id, s.name, s.text, s.lines, h));
		} else if (s.kind === 'dsh_reference') {
			root.appendChild(createDshReferenceChipElement(s.id, s, h));
		} else if (s.kind === 'dsh_command') {
			root.appendChild(createDshCommandChipElement(s.id, s.name, s.token));
		} else if (s.kind === 'file') {
			root.appendChild(createFileChipElement({
				relPath: s.path, segId: s.id, handlers: h, imageMeta: s.imageMeta,
				isDirectory: s.isDirectory === true, rootKey: s.rootKey,
				lineRange: s.startLine != null ? { startLine: s.startLine, endLine: s.endLine ?? s.startLine } : undefined,
				label: s.label, source: s.source, attachmentId: s.attachmentId, name: s.name,
			}));
		}
	}
}
