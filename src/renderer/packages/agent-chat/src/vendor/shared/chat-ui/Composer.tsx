// 输入区外壳：容器/圆角卡、顶部槽、工具行、附件条、拖拽/斜杠提示与受控输入渲染注入
import {
	useCallback,
	useMemo,
	useState,
	type ClipboardEvent,
	type DragEvent,
	type KeyboardEvent,
	type ReactNode,
} from 'react';
import { ModelPicker } from './ModelPicker';
import type {
	ChatUiAttachment,
	ChatUiComposerInputContext,
	ChatUiComposerSendState,
	ChatUiComposerVariant,
	ChatUiModel,
	ChatUiSlashCommand,
	ChatUiT,
} from './types';

/** 输入区属性：默认提供完整轻量输入卡，同时按槽位接收宿主注入 */
export interface ComposerProps {
	/** 文案注入 */
	t: ChatUiT;
	/** 受控文本值（注入受控输入根时可省略） */
	value?: string;
	/** 文本变更回调（注入受控输入根时可省略） */
	onChange?: (value: string) => void;
	/** 发送回调（返回 Promise 时按钮保持 loading） */
	onSend?: (value: string) => void | Promise<void>;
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
	/** 输入卡变体（缺省为堆叠） */
	variant?: ChatUiComposerVariant;
	/** 圆角卡追变体类名 */
	extraClass?: string;
	/** 输入体忙碌态（新建会话/加载中，标记 aria-busy） */
	busy?: boolean;
	/** 卡片上方槽（状态行等） */
	topSlot?: ReactNode;
	/** 卡片下方槽（分支行/底部扩展） */
	footerSlot?: ReactNode;
	/** 根节点末尾浮层槽（预览弹层等） */
	overlaySlot?: ReactNode;
	/** 输入体顶部历史指示槽 */
	historySlot?: ReactNode;
	/** 输入体之后、工具行之前的附加槽（插件附件等） */
	afterBodySlot?: ReactNode;
	/** 工具行之后的附加槽（语音预览/错误等） */
	capsuleFooterSlot?: ReactNode;
	/** 受控输入根渲染注入（替代默认文本域） */
	renderInput?: (context: ChatUiComposerInputContext) => ReactNode;
	/** 附件条渲染注入（替代默认附件条） */
	renderAttachments?: () => ReactNode;
	/** 工具行起始区渲染注入（替代默认 + 与模型胶囊） */
	renderToolbarStart?: () => ReactNode;
	/** 工具行附加操作渲染注入（插入到发送按钮前） */
	renderToolbarEnd?: () => ReactNode;
	/** 发送/停止按钮渲染注入（替代默认按钮） */
	renderSendButton?: (state: ChatUiComposerSendState) => ReactNode;
	/** 输入体类名覆盖 */
	bodyClassName?: string;
	/** 工具行类名覆盖 */
	toolbarClassName?: string;
	/** 工具行起始区类名覆盖 */
	toolbarStartClassName?: string;
	/** 工具行结束区类名覆盖 */
	toolbarEndClassName?: string;
	/** 圆角卡类名覆盖 */
	capsuleClassName?: string;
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
	value = '',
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
	variant = 'stacked',
	extraClass,
	busy = false,
	topSlot,
	footerSlot,
	overlaySlot,
	historySlot,
	afterBodySlot,
	capsuleFooterSlot,
	renderInput,
	renderAttachments,
	renderToolbarStart,
	renderToolbarEnd,
	renderSendButton,
	bodyClassName,
	toolbarClassName,
	toolbarStartClassName,
	toolbarEndClassName,
	capsuleClassName,
}: ComposerProps) {
	/** 模型浮层展开态 */
	const [pickerOpen, setPickerOpen] = useState(false);
	/** 本地发送进行中态：请求期间锁按钮并展示 loading */
	const [sending, setSending] = useState(false);
	/** 本地停止进行中态：请求期间锁停止按钮 */
	const [stopPending, setStopPending] = useState(false);
	/** 拖拽悬停态：展示落点提示 */
	const [dragOver, setDragOver] = useState(false);

	/** 文本变更入口：未注入变更回调时为无操作 */
	const handleChange = onChange ?? (() => undefined);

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
			await onSend?.(value);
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

	/** 是否启用拖拽落点（仅在宿主注入落点回调时接管） */
	const dropEnabled = Boolean(onDropFiles);

	/** 拖拽进入：阻止默认并展示落点提示 */
	const handleDragOver = useCallback(
		(event: DragEvent<HTMLDivElement>) => {
			if (!dropEnabled) {
				return;
			}
			event.preventDefault();
			setDragOver(true);
		},
		[dropEnabled],
	);

	/** 拖拽离开：隐藏落点提示 */
	const handleDragLeave = useCallback(() => {
		setDragOver(false);
	}, []);

	/** 拖拽落点：收集文件并回调 */
	const handleDrop = useCallback(
		(event: DragEvent<HTMLDivElement>) => {
			if (!dropEnabled) {
				return;
			}
			event.preventDefault();
			setDragOver(false);
			const files = Array.from(event.dataTransfer.files);
			if (files.length > 0) {
				onDropFiles?.(files);
			}
		},
		[dropEnabled, onDropFiles],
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

	/** 变体判定：编辑器主栏 */
	const isHero = variant === 'hero';
	/** 变体判定：追问栏 */
	const isFollowup = variant === 'followup';
	/** 圆角卡类名 */
	const capsuleClass = [
		'ref-capsule',
		isHero ? 'ref-capsule--editor-rail-hero' : 'ref-capsule--stacked-chat',
		isFollowup ? 'ref-capsule--followup-bar' : '',
		extraClass,
		capsuleClassName,
	]
		.filter(Boolean)
		.join(' ');
	/** 输入体类名 */
	const resolvedBodyClass = bodyClassName ?? (isHero ? 'ref-composer-hero-body' : 'ref-composer-stacked-body');
	/** 工具行类名 */
	const resolvedToolbarClass =
		toolbarClassName ?? (isHero ? 'ref-capsule-bar ref-capsule-bar--editor-rail' : 'ref-capsule-bar ref-capsule-bar--stacked');
	/** 工具行起始区类名 */
	const resolvedStartClass = toolbarStartClassName ?? (isHero ? 'ref-editor-rail-bar-left' : 'ref-capsule-bar-start');
	/** 工具行结束区类名 */
	const resolvedEndClass = toolbarEndClassName ?? (isHero ? 'ref-editor-rail-bar-right' : 'ref-capsule-bar-end');
	/** 输入根类名（随变体） */
	const inputClass = isHero ? 'ref-capsule-input' : 'ref-capsule-input ref-capsule-input--stacked-chat';
	/** 占位文案 */
	const resolvedPlaceholder = placeholder ?? t('chatUi.composer.placeholder', '输入消息，Enter 发送，Shift+Enter 换行');

	/** 输入根节点：注入渲染优先，否则使用默认文本域 */
	const inputNode = renderInput ? (
		renderInput({ placeholder: resolvedPlaceholder, disabled, className: inputClass })
	) : (
		<textarea
			className={`${inputClass} yuna-chat-composer-input`}
			value={value}
			placeholder={resolvedPlaceholder}
			disabled={disabled}
			rows={1}
			onChange={(event) => handleChange(event.target.value)}
			onKeyDown={handleKeyDown}
			onPaste={handlePaste}
		/>
	);

	/** 附件条节点：注入渲染优先，否则使用默认附件条 */
	const attachmentsNode = renderAttachments ? (
		renderAttachments()
	) : attachments.length > 0 ? (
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
	) : null;

	/** 工具行起始区节点：注入渲染优先，否则使用默认加号与模型胶囊 */
	const toolbarStartNode = renderToolbarStart ? (
		renderToolbarStart()
	) : (
		<>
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
		</>
	);

	/** 发送按钮状态：注入渲染时由宿主按此展示 loading 与禁用 */
	const sendState: ChatUiComposerSendState = {
		streaming,
		stopping: pendingStop,
		sending,
		canSend,
		title: sendTitle,
		send: () => {
			void handleSend();
		},
		stop: () => {
			void handleStop();
		},
	};

	/** 发送/停止按钮节点：注入渲染优先，否则使用默认按钮 */
	const sendNode = renderSendButton ? (
		renderSendButton(sendState)
	) : (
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
	);

	/** 圆角输入卡：输入体 + 附加槽 + 工具行 + 卡片尾部槽 */
	const capsule = (
		<div className={capsuleClass}>
			<div className={resolvedBodyClass} aria-busy={busy ? true : undefined}>
				{historySlot}
				{slashMatches.length > 0 ? (
					<div className="yuna-chat-slash-hint" role="listbox" aria-label={t('chatUi.composer.slashTitle', '斜杠命令')}>
						{slashMatches.map((command) => (
							<button
								key={command.name}
								type="button"
								className="yuna-chat-slash-hint-item"
								onClick={() => handleChange(`${command.name} `)}
							>
								<span className="yuna-chat-slash-hint-name">{command.name}</span>
								{command.description ? (
									<span className="yuna-chat-slash-hint-desc">{command.description}</span>
								) : null}
							</button>
						))}
					</div>
				) : null}
				{inputNode}
			</div>
			{afterBodySlot}
			<div className={resolvedToolbarClass}>
				<div className={resolvedStartClass}>{toolbarStartNode}</div>
				{isHero ? <div className="ref-capsule-bar-spacer" /> : null}
				<div className={resolvedEndClass}>
					{renderToolbarEnd ? renderToolbarEnd() : null}
					{sendNode}
				</div>
			</div>
			{capsuleFooterSlot}
		</div>
	);

	/** 是否使用堆叠布局（顶部/底部槽存在时与输入卡纵向堆叠） */
	const stacked = Boolean(topSlot) || Boolean(footerSlot);
	/** 主体内容 */
	const content = stacked ? (
		<div className="ref-composer-stack-with-branch">
			{topSlot}
			{capsule}
			{footerSlot}
		</div>
	) : (
		capsule
	);

	const rootClass = `yuna-chat-composer${dragOver ? ' is-drag-over' : ''}${className ? ` ${className}` : ''}`;
	return (
		<div
			className={rootClass}
			data-composer-card=""
			onDragOver={dropEnabled ? handleDragOver : undefined}
			onDragLeave={dropEnabled ? handleDragLeave : undefined}
			onDrop={dropEnabled ? handleDrop : undefined}
		>
			{attachmentsNode}
			{content}
			{dragOver ? (
				<div className="yuna-chat-drop-hint" aria-hidden>
					{t('chatUi.composer.drop', '松开以添加文件')}
				</div>
			) : null}
			{overlaySlot}
		</div>
	);
}
