import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
	createPastedTextArtifact,
	isSkillInvocationDomPendingUpgrade,
	isSlashCommandDomPendingUpgrade,
	newSegmentId,
	segmentsContentKey,
	segmentsToWireText,
	type ComposerLineRange,
	type ComposerSegment,
	type PersistedComposerAttachment,
} from '../../utils/composerSegments';
import {
	type FileChipDomHandlers,
	installRichFocusTracking,
	insertFileChipAtCaret,
	insertPasteChipAtCaret,
	insertPlainTextWithStaticTagsAtCaret,
	markRichRootFocused,
	placeCaretAfterFirstSlashChipElseEnd,
	readSegmentsFromRoot,
	serializeComposerSelectionToWire,
	writeSegmentsToRoot,
} from '../../utils/composerRichDom';

function dataTransferHasFiles(dt: DataTransfer | null): boolean {
	return !!dt?.types?.includes('Files');
}

/** 剪贴板只有 HTML 时兜底取纯文本：块级元素后补换行，不保留任何来源样式 */
function plainTextFromClipboardHtml(html: string): string {
	if (!html) {
		return '';
	}
	const doc = new DOMParser().parseFromString(html, 'text/html');
	doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
	// 只在相邻块级元素之间补换行（最后一个块后不补），避免粘贴后多出尾部空行
	const blocks = Array.from(
		doc.querySelectorAll('p,div,li,tr,h1,h2,h3,h4,h5,h6,blockquote,pre')
	).filter((el) => (el.textContent ?? '').trim().length > 0);
	blocks.forEach((el, i) => {
		if (i < blocks.length - 1) {
			el.after('\n');
		}
	});
	return (doc.body.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\n+$/, '');
}

type Props = {
	segments: ComposerSegment[];
	onSegmentsChange: (next: ComposerSegment[]) => void;
	className?: string;
	placeholder?: string;
	/** 点击文件 chip：打开侧栏预览（带行范围时跳到起始行） */
	onFilePreview: (relPath: string, lineRange?: ComposerLineRange) => void;
	/** 将拖放/粘贴的文件写入工作区并返回相对路径（与 @ 引用一致） */
	onComposerAttachFiles?: (files: File[]) => Promise<PersistedComposerAttachment[]>;
	/** 粘贴附件 chip 点击预览（浮层展示全文） */
	onPastePreview?: (name: string, text: string, lines: number) => void;
	/** 粘贴附件命名文案（i18n；缺省 VS Code 形态 "Pasted text #N"） */
	formatPasteName?: (index: number) => string;
	/** 与 useComposerAtMention 联动 */
	onRichInput: (root: HTMLElement) => void;
	onRichSelect: (root: HTMLElement) => void;
	onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
	onInputHeight?: (el: HTMLDivElement) => void;
	innerRef: React.RefObject<HTMLDivElement | null>;
};

export function ComposerRichInput({
	segments,
	onSegmentsChange,
	className,
	placeholder,
	onFilePreview,
	onComposerAttachFiles,
	onPastePreview,
	formatPasteName,
	onRichInput,
	onRichSelect,
	onKeyDown,
	onInputHeight,
	innerRef,
}: Props) {
	const focusedRef = useRef(false);
	// info 输入法组合态：组合期间跳过浮层重同步与高度重算，避免候选词按键触发额外渲染
	const composingRef = useRef(false);
	const lastEmittedRef = useRef<string>('');
	const dragDepthRef = useRef(0);
	const [fileDragOver, setFileDragOver] = useState(false);

	/** 浏览器常在空 contenteditable 里塞 <br>，:empty 伪类失效；按 segments 判定是否显示 placeholder */
	const showPlaceholder =
		Boolean((placeholder ?? '').trim()) && segmentsToWireText(segments).trim() === '';

	const placeCaretAtContentStart = useCallback(() => {
		const el = innerRef.current;
		if (!el) {
			return;
		}
		try {
			const range = document.createRange();
			range.setStart(el, 0);
			range.collapse(true);
			const sel = window.getSelection();
			if (!sel) {
				return;
			}
			sel.removeAllRanges();
			sel.addRange(range);
		} catch {
			/* 忽略空或异常 DOM */
		}
	}, [innerRef]);

	const emitFromDom = useCallback(() => {
		const el = innerRef.current;
		if (!el) {
			return;
		}
		const next = readSegmentsFromRoot(el);
		lastEmittedRef.current = segmentsToWireText(next);
		onSegmentsChange(next);
	}, [innerRef, onSegmentsChange]);

	const domHandlers = useMemo<FileChipDomHandlers>(
		() => ({
			onPreview: onFilePreview,
			onPastePreview,
			onStructureChange: () => {
				const el = innerRef.current;
				if (!el) {
					return;
				}
				const next = readSegmentsFromRoot(el);
				lastEmittedRef.current = segmentsToWireText(next);
				onSegmentsChange(next);
			},
		}),
		[innerRef, onFilePreview, onSegmentsChange, onPastePreview]
	);

	const consumeDroppedOrPastedFiles = useCallback(
		async (files: File[]) => {
			if (!onComposerAttachFiles || files.length === 0) {
				return;
			}
			const nonEmpty = files.filter((f) => f.size > 0);
			if (nonEmpty.length === 0) {
				return;
			}
			let attachments: PersistedComposerAttachment[];
			try {
				attachments = await onComposerAttachFiles(nonEmpty);
			} catch {
				return;
			}
			const el = innerRef.current;
			if (!el) {
				return;
			}
			el.focus();
			for (const att of attachments) {
				insertFileChipAtCaret({
					root: el,
					relPath: att.relPath,
					segId: newSegmentId(),
					handlers: domHandlers,
					imageMeta: att.imageMeta,
					source: att.source,
					attachmentId: att.attachmentId,
					name: att.name,
				});
			}
		},
		[innerRef, onComposerAttachFiles, domHandlers]
	);

	useLayoutEffect(() => {
		const el = innerRef.current;
		if (!el) {
			return;
		}
		// info 组合输入期间不写回受控内容，避免打断输入法候选与光标
		if (focusedRef.current && composingRef.current) {
			return;
		}
		const wire = segmentsToWireText(segments);
		if (wire === '') {
			if (el.innerHTML !== '') {
				el.innerHTML = '';
			}
			lastEmittedRef.current = '';
			return;
		}
		const domSegs = readSegmentsFromRoot(el);
		const propKey = segmentsContentKey(segments);
		const domKey = segmentsContentKey(domSegs);
		if (propKey === domKey) {
			lastEmittedRef.current = wire;
			return;
		}
		const domWire = segmentsToWireText(domSegs);
		if (focusedRef.current) {
			// 菜单回车时往往只打了「/」或半段命令：props 可能已切到完整命令/chip，
			// DOM 仍停在旧前缀（包括模糊匹配选中的场景），这时须允许受控写回。
			const allowSyncWhileFocused =
				domWire === wire ||
				isSlashCommandDomPendingUpgrade(segments, domSegs) ||
				isSkillInvocationDomPendingUpgrade(segments, domSegs) ||
				(wire.length > domWire.length && wire.startsWith(domWire));
			if (!allowSyncWhileFocused) {
				return;
			}
			writeSegmentsToRoot(el, segments, domHandlers);
			lastEmittedRef.current = wire;
			placeCaretAfterFirstSlashChipElseEnd(el);
			return;
		}
		writeSegmentsToRoot(el, segments, domHandlers);
		lastEmittedRef.current = wire;
		placeCaretAfterFirstSlashChipElseEnd(el);
	}, [segments, innerRef, domHandlers]);

	/** 仅这些键会移动光标但不走 composition 的 input 事件，需补一次 @/slash overlay 同步 */
	const KEYS_NEED_RICH_OVERLAY_RESYNC = new Set([
		'ArrowLeft',
		'ArrowRight',
		'ArrowUp',
		'ArrowDown',
		'Home',
		'End',
		'PageUp',
		'PageDown',
	]);

	/** 组合结束：回读最终文本并恢复浮层与高度同步 */
	const finalizeComposition = useCallback(() => {
		emitFromDom();
		const el = innerRef.current;
		if (el) {
			onRichInput(el);
		}
		if (el && onInputHeight) {
			onInputHeight(el);
		}
	}, [emitFromDom, innerRef, onRichInput, onInputHeight]);

	const handleInput = () => {
		// info 组合输入期间只让输入法维护 DOM，提交组合后再统一回读/同步
		if (composingRef.current) {
			return;
		}
		emitFromDom();
		const el = innerRef.current;
		if (el) {
			onRichInput(el);
		}
		if (el && onInputHeight) {
			onInputHeight(el);
		}
	};

	const onPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
		const list = e.clipboardData?.files;
		if (list?.length) {
			if (!onComposerAttachFiles) {
				return;
			}
			const files = Array.from(list).filter((f) => f.size > 0);
			if (files.length === 0) {
				return;
			}
			e.preventDefault();
			void consumeDroppedOrPastedFiles(files);
			return;
		}
		const el = innerRef.current;
		if (!el) {
			return;
		}
		// info 纯文本粘贴：外部富文本（网页/文档/编辑器）自带的背景与内联样式一律丢弃，只落纯文本
		const plain = e.clipboardData?.getData('text/plain') ?? '';
		const text = plain.length > 0 ? plain : plainTextFromClipboardHtml(e.clipboardData?.getData('text/html') ?? '');
		if (text.length === 0) {
			return;
		}
		e.preventDefault();
		// info VS Code 相同分流：大段"文档状"文本转虚拟粘贴附件（chip 承载全文），超长单行仍内联插入
		const existingNames = segments
			.filter((s): s is Extract<ComposerSegment, { kind: 'paste' }> => s.kind === 'paste')
			.map((s) => s.name);
		const artifact = createPastedTextArtifact(text, existingNames, {
			...(formatPasteName ? { nameFn: formatPasteName } : {}),
		});
		if (artifact) {
			insertPasteChipAtCaret(el, artifact.name, artifact.text, artifact.lines, newSegmentId(), domHandlers);
			emitFromDom();
			onRichInput(el);
			if (onInputHeight) {
				onInputHeight(el);
			}
			return;
		}
		insertPlainTextWithStaticTagsAtCaret(el, text);
		emitFromDom();
		onRichInput(el);
		if (onInputHeight) {
			onInputHeight(el);
		}
	};

	// info 复制拦截：chip 为 contenteditable=false 元素，原生复制会丢引用 token（只剩展示名/「×」）
	const onCopy = (e: React.ClipboardEvent<HTMLDivElement>) => {
		const el = innerRef.current;
		if (!el) {
			return;
		}
		const sel = window.getSelection();
		if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
			return;
		}
		const wire = serializeComposerSelectionToWire(el, sel.getRangeAt(0));
		if (!wire || !e.clipboardData) {
			return;
		}
		// info 以选区还原出的 wire 文本覆盖剪贴板（@路径 / ./skill / /command / @kb:id）
		e.preventDefault();
		e.clipboardData.setData('text/plain', wire);
	};

	const onDragEnter = (e: React.DragEvent) => {
		if (!onComposerAttachFiles || !dataTransferHasFiles(e.dataTransfer)) {
			return;
		}
		e.preventDefault();
		e.stopPropagation();
		dragDepthRef.current += 1;
		setFileDragOver(true);
	};

	const onDragLeave = (e: React.DragEvent) => {
		if (!onComposerAttachFiles) {
			return;
		}
		e.preventDefault();
		e.stopPropagation();
		dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
		if (dragDepthRef.current === 0) {
			setFileDragOver(false);
		}
	};

	const onDragOver = (e: React.DragEvent) => {
		if (!onComposerAttachFiles || !dataTransferHasFiles(e.dataTransfer)) {
			return;
		}
		e.preventDefault();
		e.stopPropagation();
		e.dataTransfer.dropEffect = 'copy';
	};

	const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
		e.preventDefault();
		e.stopPropagation();
		dragDepthRef.current = 0;
		setFileDragOver(false);
		if (!onComposerAttachFiles) {
			return;
		}
		const files = Array.from(e.dataTransfer.files ?? []).filter((f) => f.size > 0);
		if (files.length === 0) {
			return;
		}
		void consumeDroppedOrPastedFiles(files);
	};

	return (
		<div
			className={['ref-composer-rich-wrap', fileDragOver ? 'is-file-drag-over' : ''].filter(Boolean).join(' ')}
			onDragEnter={onDragEnter}
			onDragLeave={onDragLeave}
			onDragOver={onDragOver}
		>
			<div
				ref={innerRef as React.Ref<HTMLDivElement>}
				className={['ref-composer-rich-input', showPlaceholder ? 'ref-composer-rich-input--ph' : '', className]
					.filter(Boolean)
					.join(' ')}
				contentEditable
				suppressContentEditableWarning
				role="textbox"
				aria-multiline="true"
				aria-placeholder={placeholder?.trim() ? placeholder : undefined}
				data-placeholder={placeholder || ''}
				onFocus={() => {
					focusedRef.current = true;
					// info 标记最后聚焦的富文本输入框并跟踪光标快照（「添加到对话」光标感知数据源）
					installRichFocusTracking();
					const focusedEl = innerRef.current;
					if (focusedEl) {
						markRichRootFocused(focusedEl);
					}
					if (segmentsToWireText(segments).trim() !== '') {
						return;
					}
					/* 空 contenteditable 聚焦后 WebKit 可能插入 <br>，选区落在其后 */
					requestAnimationFrame(() => {
						requestAnimationFrame(() => {
							if (segmentsToWireText(segments).trim() !== '') {
								return;
							}
							placeCaretAtContentStart();
						});
					});
				}}
				onBlur={() => {
					focusedRef.current = false;
					composingRef.current = false;
				}}
				onCompositionStart={() => {
					composingRef.current = true;
				}}
				onCompositionEnd={() => {
					composingRef.current = false;
					// info 等浏览器提交最终组合文本后再回读，避免读到候选态中间文本
					queueMicrotask(finalizeComposition);
				}}
				onInput={handleInput}
				onPaste={onPaste}
				onCopy={onCopy}
				onDrop={onDrop}
				onSelect={() => {
					const el = innerRef.current;
					if (el) {
						onRichSelect(el);
					}
				}}
				onKeyUp={(e) => {
					// info 组合输入确认候选时的按键不触发浮层同步与高度重算
					if (composingRef.current) {
						return;
					}
					const el = innerRef.current;
					/* onInput 已同步可打印字符；此处避免每键重复 syncComposerOverlays 造成卡顿 */
					if (el && KEYS_NEED_RICH_OVERLAY_RESYNC.has(e.key)) {
						onRichInput(el);
					}
					if (e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete') {
						const ed = innerRef.current;
						if (ed && onInputHeight) {
							onInputHeight(ed);
						}
					}
				}}
				onMouseUp={() => {
					const el = innerRef.current;
					if (el) {
						onRichSelect(el);
					}
				}}
				onKeyDown={onKeyDown}
			/>
		</div>
	);
}
