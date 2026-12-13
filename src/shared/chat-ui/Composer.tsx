// 受控富输入：模型胶囊、附件入口、发送/停止 loading、Enter 发送、拖拽粘贴与斜杠提示
import { useCallback, useMemo, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ModelPicker } from './ModelPicker';
import type {
	ChatUiAttachment,
	ChatUiModel,
	ChatUiSlashCommand,
	ChatUiT,
} from './types';

/** 输入区属性 */
export interface ComposerProps {
	/** 文案注入 */
	t: ChatUiT;
	/** 受控文本值 */
	value: string;
	/** 文本变更回调 */
	onChange: (value: string) => void;
	/** 发送回调（返回 Promise 时按钮保持 loading） */
	onSend: (value: string) => void | Promise<void>;
	/** 停止生成回调 */
	onStop?: () => void | Promise<void>;
	/** 是否正在生成 */
	streaming?: boolean;
	/** 停止请求是否进行中 */
	stopping?: boolean;
	/** 是否整体禁用 */
	disabled?: boolean;
	/** 占位文案 */
	placeholder?: string;
	/** 可选模型列表 */
	models?: ChatUiModel[];
	/** 当前选中模型 id */
	selectedModelId?: string;
	/** 选择模型回调 */
	onSelectModel?: (model: ChatUiModel) => void;
	/** 输入区附件列表 */
	attachments?: ChatUiAttachment[];
	/** 选择图片/附件回调 */
	onPickImages?: () => void | Promise<void>;
	/** 移除附件回调 */
	onRemoveAttachment?: (id: string) => void;
	/** 打开附件回调 */
	onOpenImage?: (attachment: ChatUiAttachment) => void;
	/** 粘贴文本回调 */
	onPasteText?: (text: string) => void;
	/** 粘贴文件回调 */
	onPasteFiles?: (files: File[]) => void;
	/** 拖拽落点文件回调 */
	onDropFiles?: (files: File[]) => void;
	/** 斜杠命令提示项 */
	slashCommands?: ChatUiSlashCommand[];
	/** 追加类名 */
	className?: string;
}

/** 加号图标 */
function PlusIcon(): ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="18" height="18" fill="none" aria-hidden>
			<path d="M8 3.5v9M3.5 8h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
		</svg>
	);
}

/** 展开箭头 */
function ChevronIcon(): ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden className="ref-model-chev">
			<path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 发送箭头 */
function SendArrow(): ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden className="ref-send-icon">
			<path d="M8 13V3.5M8 3.5l5 5M8 3.5l-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 停止方块 */
function StopIcon(): ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden className="ref-send-icon">
			<rect x="4.5" y="4.5" width="7" height="7" rx="1.6" fill="currentColor" />
		</svg>
	);
}

/** 移除附件图标 */
function RemoveIcon(): ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="10" height="10" fill="none" aria-hidden>
			<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
		</svg>
	);
}

/** 输入区组件 */
export function Composer({
	t,
	value,
	onChange,
	onSend,
	onStop,
	streaming = false,
	stopping = false,
	disabled = false,
	placeholder,
	models = [],
	selectedModelId,
	onSelectModel,
	attachments = [],
	onPickImages,
	onRemoveAttachment,
	onOpenImage,
	onPasteText,
	onPasteFiles,
	onDropFiles,
	slashCommands = [],
	className,
}: ComposerProps) {
	/** 模型浮层展开态 */
	const [pickerOpen, setPickerOpen] = useState(false);
	/** 本地发送进行中态：请求期间锁按钮并展示 loading */
	const [sending, setSending] = useState(false);
	/** 本地停止进行中态：请求期间锁停止按钮 */
	const [stopPending, setStopPending] = useState(false);
	/** 拖拽悬停态：展示落点提示 */
	const [dragOver, setDragOver] = useState(false);

	/** 当前选中模型条目 */
	const selectedModel = useMemo(
		() => models.find((model) => model.id === selectedModelId) ?? null,
		[models, selectedModelId],
	);

	/** 模型胶囊文案 */
	const modelLabel = selectedModel?.label ?? t('chatUi.composer.selectModel', '选择模型');
	/** 是否可打开模型浮层 */
	const canPickModel = Boolean(onSelectModel) && models.length > 0;
	/** 是否可发送 */
	const canSend = !disabled && !streaming && !sending && (value.trim().length > 0 || attachments.length > 0);
	/** 是否处于停止请求中（宿主与本地合并） */
	const pendingStop = stopping || stopPending;

	/** 发送处理：防重复触发，请求期间保持 loading */
	const handleSend = useCallback(async () => {
		if (!canSend) {
			return;
		}
		setSending(true);
		try {
			await onSend(value);
		} catch {
			// 宿主负责错误提示，输入区仅复位 loading
		} finally {
			setSending(false);
		}
	}, [canSend, onSend, value]);

	/** 停止处理：防重复触发，请求期间保持 loading */
	const handleStop = useCallback(async () => {
		if (pendingStop || !onStop) {
			return;
		}
		setStopPending(true);
		try {
			await onStop();
		} catch {
			// 宿主负责错误提示，输入区仅复位 loading
		} finally {
			setStopPending(false);
		}
	}, [pendingStop, onStop]);

	/** 选择图片：请求期间禁用入口 */
	const handlePickImages = useCallback(() => {
		if (!onPickImages) {
			return;
		}
		void Promise.resolve(onPickImages()).catch(() => undefined);
	}, [onPickImages]);

	/** 键盘处理：Enter 发送、Shift+Enter 换行，输入法组合期忽略 */
	const handleKeyDown = useCallback(
		(event: KeyboardEvent<HTMLTextAreaElement>) => {
			if (event.nativeEvent.isComposing) {
				return;
			}
			if (event.key === 'Enter' && !event.shiftKey) {
				event.preventDefault();
				void handleSend();
			}
		},
		[handleSend],
	);

	/** 粘贴处理：优先接管文件，文本透传给宿主 */
	const handlePaste = useCallback(
		(event: ClipboardEvent<HTMLTextAreaElement>) => {
			const files = Array.from(event.clipboardData.files);
			if (files.length > 0 && onPasteFiles) {
				event.preventDefault();
				onPasteFiles(files);
				return;
			}
			const text = event.clipboardData.getData('text');
			if (text) {
				onPasteText?.(text);
			}
		},
		[onPasteFiles, onPasteText],
	);

	/** 拖拽进入：阻止默认并展示落点提示 */
	const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
		event.preventDefault();
		setDragOver(true);
	}, []);

	/** 拖拽离开：隐藏落点提示 */
	const handleDragLeave = useCallback(() => {
		setDragOver(false);
	}, []);

	/** 拖拽落点：收集文件并回调 */
	const handleDrop = useCallback(
		(event: DragEvent<HTMLDivElement>) => {
			event.preventDefault();
			setDragOver(false);
			const files = Array.from(event.dataTransfer.files);
			if (files.length > 0) {
				onDropFiles?.(files);
			}
		},
		[onDropFiles],
	);

	/** 斜杠提示：仅在以斜杠开头且未输入空格时展示 */
	const slashQuery = value.startsWith('/') && !value.includes(' ') ? value.slice(1) : null;
	const slashMatches = useMemo(
		() => (slashQuery === null ? [] : slashCommands.filter((item) => item.name.replace(/^\//, '').startsWith(slashQuery))),
		[slashQuery, slashCommands],
	);

	/** 发送按钮标题 */
	const sendTitle = pendingStop
		? t('chatUi.composer.stopping', '正在停止')
		: streaming
			? t('chatUi.composer.stop', '停止生成')
			: t('chatUi.composer.send', '发送');

	const rootClass = `yuna-chat-composer${dragOver ? ' is-drag-over' : ''}${className ? ` ${className}` : ''}`;
	return (
		<div className={rootClass} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
			{attachments.length > 0 ? (
				<div className="ref-composer-attachments">
					{attachments.map((attachment) => (
						<div key={attachment.id} className={`ref-composer-attachment is-${attachment.kind}`}>
							<button
								type="button"
								className="ref-composer-attachment-thumb"
								title={attachment.name}
								aria-label={attachment.name}
								onClick={() => onOpenImage?.(attachment)}
							>
								{attachment.thumbnailUrl ? (
									<img className="ref-composer-attachment-img" src={attachment.thumbnailUrl} alt={attachment.name} />
								) : (
									<span className="ref-composer-attachment-file">{attachment.name}</span>
								)}
							</button>
							{onRemoveAttachment ? (
								<button
									type="button"
									className="ref-composer-attachment-remove"
									title={t('chatUi.composer.remove', '移除附件')}
									aria-label={t('chatUi.composer.remove', '移除附件')}
									onClick={() => onRemoveAttachment(attachment.id)}
								>
									<RemoveIcon />
								</button>
							) : null}
						</div>
					))}
				</div>
			) : null}
			<div className="ref-capsule ref-capsule--stacked-chat ref-composer-stacked-body">
				{slashMatches.length > 0 ? (
					<div className="yuna-chat-slash-hint" role="listbox" aria-label={t('chatUi.composer.slashTitle', '斜杠命令')}>
						{slashMatches.map((command) => (
							<button
								key={command.name}
								type="button"
								className="yuna-chat-slash-hint-item"
								onClick={() => onChange(`${command.name} `)}
							>
								<span className="yuna-chat-slash-hint-name">{command.name}</span>
								{command.description ? (
									<span className="yuna-chat-slash-hint-desc">{command.description}</span>
								) : null}
							</button>
						))}
					</div>
				) : null}
				<textarea
					className="ref-capsule-input ref-capsule-input--stacked-chat yuna-chat-composer-input"
					value={value}
					placeholder={placeholder ?? t('chatUi.composer.placeholder', '输入消息，Enter 发送，Shift+Enter 换行')}
					disabled={disabled}
					rows={1}
					onChange={(event) => onChange(event.target.value)}
					onKeyDown={handleKeyDown}
					onPaste={handlePaste}
				/>
				<div className="ref-capsule-bar ref-capsule-bar--stacked">
					<div className="ref-capsule-bar-start">
						<div className="ref-plus-anchor">
							<button
								type="button"
								className="ref-plus-btn"
								title={t('chatUi.composer.add', '添加附件')}
								aria-label={t('chatUi.composer.add', '添加附件')}
								disabled={!onPickImages || disabled}
								onClick={handlePickImages}
							>
								<PlusIcon />
							</button>
						</div>
						<div className="ref-model-pill-anchor yuna-chat-model-anchor">
							<button
								type="button"
								className="ref-model-pill"
								aria-haspopup="listbox"
								aria-expanded={pickerOpen}
								disabled={!canPickModel || disabled}
								onClick={() => setPickerOpen((open) => !open)}
							>
								<span className="ref-model-name">{modelLabel}</span>
								<ChevronIcon />
							</button>
							{onSelectModel ? (
								<ModelPicker
									t={t}
									open={pickerOpen}
									models={models}
									selectedId={selectedModelId}
									onSelect={onSelectModel}
									onClose={() => setPickerOpen(false)}
								/>
							) : null}
						</div>
					</div>
					<div className="ref-capsule-bar-end">
						<button
							type="button"
							className={`ref-send-btn${streaming ? ' is-stop' : ''}${pendingStop ? ' is-stopping' : ''}`}
							title={sendTitle}
							aria-label={sendTitle}
							aria-busy={sending || pendingStop ? true : undefined}
							disabled={pendingStop || (streaming ? false : !canSend)}
							onClick={() => {
								if (pendingStop) {
									return;
								}
								if (streaming) {
									void handleStop();
									return;
								}
								void handleSend();
							}}
						>
							{pendingStop ? (
								<span className="ref-inline-spinner ref-send-spinner" aria-hidden />
							) : streaming ? (
								<StopIcon />
							) : sending ? (
								<span className="ref-inline-spinner ref-send-spinner" aria-hidden />
							) : (
								<SendArrow />
							)}
						</button>
					</div>
				</div>
			</div>
			{dragOver ? (
				<div className="yuna-chat-drop-hint" aria-hidden>
					{t('chatUi.composer.drop', '松开以添加文件')}
				</div>
			) : null}
		</div>
	);
}
