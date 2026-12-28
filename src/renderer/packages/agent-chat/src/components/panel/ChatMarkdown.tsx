import {
	Children,
	Fragment,
	createContext,
	isValidElement,
	lazy,
	memo,
	Suspense,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	type ComponentProps,
	type KeyboardEvent,
	type MouseEvent as ReactMouseEvent,
	type ReactElement,
	type ReactNode,
} from 'react';
import { Markdown } from '../../vendor/shared/chat-ui';
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import type {
	ChatUiCodeFenceRenderArgs,
	ChatUiCodeFenceRenderer,
	ChatUiMarkdownBlock,
	ChatUiMarkdownBlockKind,
	ChatUiMarkdownComponents,
	ChatUiMarkdownRenderers,
} from '../../vendor/shared/chat-ui';
import { AgentActivityGroup } from './AgentActivityGroup';
import { AgentPreflightShell } from './AgentPreflightShell';
import { PreflightThinkingItem } from './PreflightThinkingItem';
import { AnimatedHeightReveal } from '../common/AnimatedHeightReveal';
import { AgentCommandCard } from './AgentCommandCard';
// info 错误气泡正文：超过 8 行折叠并支持展开
import { AgentErrorBubble } from './AgentErrorBubble';
// info 设备调用投影卡（details.xdev 存在或参数投影命中时接管通用工具卡渲染）
import { XdevToolCallCard } from './XdevToolCallCard';
import { extractXdevDispatch, deriveXdevFromCall, type XdevRenderDispatch } from '../../vendor/renderer/packages/ide/src/types/xdevDispatch';
import { AgentDiffCard } from './AgentDiffCard';
import { AgentStreamingFenceCard } from './AgentStreamingFenceCard';
import { ChatCodeFence } from './ChatCodeFence';
import { WidgetBlock } from './WidgetBlock';
import { WidgetStreamingBlock } from './WidgetStreamingBlock';
import { isDynamicUiFenceLanguage, DYNAMIC_UI_FENCE_LANGUAGE } from './widgetBlockUtils';
import { ComposerActionsContext } from '../shell/ComposerActionsContext';
import { AgentEditCard } from './AgentEditCard';
import { AgentToolCard } from './AgentToolCard';
import { AgentMediaAttachments } from './media/AgentMediaAttachments';
import { extractMediaPathsFromContent } from '../../utils/toolMediaPreviewCore';
import { stripProtocolLeaksForDisplay } from '../../utils/protocolLeakDisplay';
import { resolveReadResultView } from '../../utils/readResultViewCore';
import { AgentDebugCard } from './debugCard/AgentDebugCard';
import { buildDebugViewBlockFromToolCall } from './debugCard/utils';
import type { DebugViewBlock } from './debugCard/types';
import { ComposerThoughtBlock } from './ComposerThoughtBlock';
// info 工具结果结果卡懒加载：其内部链路含 monaco colorize（agentResultMonaco → extHostBoot →
// info extHostRuntime → monaco 全家桶），静态导入会把整个重包闭包带进轻量窗口的动态导入
// info 预取表（__vite__mapDeps 在调用瞬间预取全部下标，等于实际下载）。卡片仅在会话含
// info 工具调用结果时才渲染，懒加载不改变主入口功能，仅让桌宠等轻量窗口详情首帧不再连带重包
const AgentResultCard = lazy(() =>
	import('./AgentResultCard').then((mod) => ({ default: mod.AgentResultCard })),
);
// info 模块级预热：ChatMarkdown 求值即预取 AgentResultCard 分包（不 await，不阻塞首帧）。
// info 流式高频重渲染期间工具卡到达时 lazy 已解析完毕，Suspense 边界不再长时间挂起，
// info 消除 hydration 重试循环被同步更新反复打断的暴露面
void import('./AgentResultCard');
import {
	buildStreamingToolSegments,
	fileEditChangeKey,
	segmentAssistantContentUnified,
	type AssistantSegment,
	type StreamingToolPreview,
} from '../../utils/agentChatSegments';
import {
	isStructuredAssistantMessage,
	parseAgentAssistantPayload,
	parseAgentAssistantPayloadRepaired,
} from '../../utils/agentStructuredMessage';
import { useI18n } from '../../i18n';
import { useTypewriter } from '../../hooks/useTypewriter';
import type { TurnTokenUsage } from '../../types/ipcTypes';
import type { ChatMessageErrorInfo } from '../../types/threadTypes';
import { liveBlocksToAssistantSegmentsIncremental, type LiveAgentBlocksState } from '../../../../ide/src/features/yuna/utils/liveAgentSegmentList';
import { debugLog } from '../../utils/debugLog';
import { isDevEnv } from './devEnv';
import { splitCodeTextByUrlParts } from '../../utils/codeBlockLinks';
import { useDomColorScheme } from '../../utils/useDomColorScheme';
import { highlightCodeInWorker } from '../../utils/agentRenderWorkerClient';
import {
	advanceMarkdownBlocks,
	createMarkdownBlocksState,
	getMarkdownBlocks,
	resolveMarkdownFrame,
	type MarkdownBlocksState,
} from '../../utils/markdownBlockCache';

type ThinkingSegment = Extract<AssistantSegment, { type: 'thinking' }>;
type RenderUnit =
	| Exclude<AssistantSegment, { type: 'thinking' }>
	| { type: 'thinking_group'; chunks: ThinkingSegment[] };

/** IDE 内容块数据：携带原始渲染单元与宿主渲染上下文 */
interface IdeBlockData {
	/** 原始渲染单元 */
	unit?: RenderUnit;
	/** 是否处于过程区壳内 */
	insideShell: boolean;
	/** 思考块之后是否已出现工具类工作 */
	thinkingFollowing: boolean;
	/** 活动组之后是否已出现工具类工作 */
	activityFollowing: boolean;
	/** 设备调用投影 */
	xdev?: XdevRenderDispatch;
	/** 调试视图块 */
	debugBlock?: DebugViewBlock;
	/** 错误气泡文本 */
	errorText?: string;
	/** 过程区壳内子块 */
	preflightBlocks?: IdeMarkdownBlock[];
	/** 过程区壳配置 */
	preflightConfig?: {
		/** 是否流式进行中 */
		liveTurn: boolean;
		/** 是否已有结果区 */
		hasOutcome: boolean;
		/** 壳内是否有可展开的过程内容 */
		hasBody: boolean;
		/** 是否等待后台任务 */
		awaitingAsyncWork: boolean;
		/** 当前阶段 */
		phase: 'thinking' | 'streaming' | 'done';
		/** 令牌用量 */
		tokenUsage: TurnTokenUsage | null;
		/** 是否即时切换 */
		instantToggle: boolean;
		/** 请求诊断状态补充（括号内文案） */
		statusNote?: string;
		/** 即时切换判定 */
		shouldInstantToggle?: () => boolean;
		/** 布局变化回调 */
		onLayoutChange?: () => void;
		/** 停止等待后台任务回调 */
		onStopAwaitingAsyncWork?: () => void;
	};
}

/** IDE 内容块：kind 决定共享内核的注册表分发 */
interface IdeMarkdownBlock extends ChatUiMarkdownBlock {
	/** 块类型 */
	kind: ChatUiMarkdownBlockKind;
	/** 块载荷 */
	data: IdeBlockData;
}

/**
 * 结构化协议原文防御：识别 `{"_asyncAssistant":1,...}` 包络并返回可读文本。
 * 返回 null 表示非包络内容（调用方走原渲染路径）；
 * 返回空串表示包络命中但无文本块（调用方渲染空态占位文案）。
 * 解析采用「严格 ?? 修复」两级兜底，脏历史（尾部截断/夹带裸文本）同样可提取。
 */
function readableTextFromRawEnvelope(content: string): string | null {
	if (!isStructuredAssistantMessage(content)) {
		return null;
	}
	const payload =
		parseAgentAssistantPayload(content) ??
		parseAgentAssistantPayloadRepaired(content);
	if (!payload) {
		return '';
	}
	return payload.parts
		.filter((p): p is { type: 'text'; text: string } => p.type === 'text')
		.map((p) => p.text)
		.join('\n\n')
		.trim();
}

function hasVisibleMarkdownNode(node: ReactNode): boolean {
	if (node == null || typeof node === 'boolean') {
		return false;
	}
	if (typeof node === 'string') {
		return node.trim().length > 0;
	}
	if (typeof node === 'number') {
		return true;
	}
	if (Array.isArray(node)) {
		return node.some((item) => hasVisibleMarkdownNode(item));
	}
	if (!isValidElement(node)) {
		return false;
	}
	const element = node as ReactElement<{ children?: ReactNode }>;
	if (typeof node.type === 'string' && ['img', 'video', 'audio', 'svg', 'hr'].includes(node.type)) {
		return true;
	}
	return hasVisibleMarkdownNode(element.props.children);
}

function visibleMarkdownChildren(children: ReactNode): ReactNode[] {
	return Children.toArray(children).filter((child) => hasVisibleMarkdownNode(child));
}

/** 大代码块触发 Shiki 高亮的字符阈值：仅大段代码下沉 worker，小片段保持现有纯文本渲染 */
const MARKDOWN_SHIKI_MIN_CHARS = 2000;

/** 高亮防抖时长：流式输出内容持续变化，稳定后才发起 worker 请求，避免请求风暴 */
const MARKDOWN_SHIKI_DEBOUNCE_MS = 220;

/** 代码高亮视口激活器：全文档共用一个观察器，首次进入视口后常驻激活态 */
class MarkdownCodeViewportActivator {
	/** 跨代码块共享的视口观察器 */
	private observer: IntersectionObserver | undefined;
	/** 已登记但尚未进入视口的回调 */
	private readonly activators = new Map<Element, () => void>();

	/** 登记元素并在首次相交时激活 */
	observe(element: Element, activate: () => void): () => void {
		if (typeof IntersectionObserver === 'undefined') {
			activate();
			return () => undefined;
		}
		this.observer ??= new IntersectionObserver((entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				const current = this.activators.get(entry.target);
				if (!current) continue;
				this.activators.delete(entry.target);
				this.observer?.unobserve(entry.target);
				current();
			}
			if (this.activators.size === 0) {
				this.observer?.disconnect();
				this.observer = undefined;
			}
		});
		this.activators.set(element, activate);
		this.observer.observe(element);
		return () => {
			this.activators.delete(element);
			this.observer?.unobserve(element);
			if (this.activators.size === 0) {
				this.observer?.disconnect();
				this.observer = undefined;
			}
		};
	}
}

/** 聊天代码块共享视口激活器 */
const markdownCodeViewportActivator = new MarkdownCodeViewportActivator();

type ShikiCodeFenceProps = {
	/** 围栏代码块纯文本 */
	code: string;
	/** 围栏语言名 */
	lang: string;
	/** 外层 pre 属性（保留原有 className 等） */
	preProps: Omit<ComponentProps<'pre'>, 'children'>;
	/** 内层 code className */
	codeClassName?: string;
	/** 用代码块头部包裹 pre 节点 */
	frame: (pre: ReactNode) => ReactNode;
};

/**
 * 大代码块 Shiki 高亮：高亮在大代码块稳定后经 worker 计算，
 * 计算期间与失败降级时都保持现有纯文本渲染，避免空白或闪烁。
 */
function ShikiCodeFence({ code, lang, preProps, codeClassName, frame }: ShikiCodeFenceProps) {
	const colorScheme = useDomColorScheme();
	const preRef = useRef<HTMLPreElement>(null);
	const [visible, setVisible] = useState(false);
	const [html, setHtml] = useState<string | null>(null);
	const timerRef = useRef<number | null>(null);
	const activate = useCallback(() => setVisible(true), []);

	useEffect(() => {
		if (visible || !lang || !preRef.current) return;
		return markdownCodeViewportActivator.observe(preRef.current, activate);
	}, [activate, lang, visible]);

	useEffect(() => {
		setHtml(null);
		if (!visible || !lang || code.length < MARKDOWN_SHIKI_MIN_CHARS) {
			return;
		}
		let cancelled = false;
		timerRef.current = window.setTimeout(() => {
			void highlightCodeInWorker({ text: code, lang, colorScheme }).then(
				(result) => {
					if (!cancelled && !result.degraded && result.html) {
						setHtml(result.html);
					}
				},
				() => {
					/* info 高亮失败保持纯文本，不打断渲染 */
				}
			);
		}, MARKDOWN_SHIKI_DEBOUNCE_MS);
		return () => {
			cancelled = true;
			if (timerRef.current !== null) {
				window.clearTimeout(timerRef.current);
				timerRef.current = null;
			}
		};
	}, [code, lang, colorScheme, visible]);

	return frame(
		<pre ref={preRef} {...preProps}>
			{html ? (
				<code className={codeClassName} dangerouslySetInnerHTML={{ __html: html }} />
			) : (
				<code className={codeClassName}>{code}</code>
			)}
		</pre>
	);
}

/**
 * markdown 链接统一外部浏览器打开：拦截默认导航，避免 IDE 界面被原地跳转；
 * shell.openExternal 失败或不可用时回退 window.open 新窗口
 * @param href 链接地址
 */
async function openMarkdownLinkExternal(href: string): Promise<void> {
	try {
		await window.electron?.openExternal?.(href);
	} catch {
		window.open(href, '_blank', 'noopener,noreferrer');
	}
}

/** markdown 锚点元素 props（node 由 react-markdown 注入，不透传） */
type MarkdownAnchorProps = ComponentProps<'a'> & { node?: unknown };

/** markdown 链接渲染：点击交系统默认浏览器，不复用 href 默认导航 */
function MarkdownAnchor({ node: _node, href, children, ...props }: MarkdownAnchorProps) {
	const handleClick = useCallback(
		(event: ReactMouseEvent<HTMLAnchorElement>) => {
			if (!href) return;
			// info 含修饰键时保留浏览器默认行为（如中键/Ctrl+点击由用户自行处理）
			event.preventDefault();
			void openMarkdownLinkExternal(href);
		},
		[href],
	);
	return (
		<a {...props} href={href} onClick={handleClick}>
			{children}
		</a>

	);
}

/** markdown 图片属性（node 由 react-markdown 注入，不透传） */
type MarkdownImageProps = ComponentProps<'img'> & { node?: unknown };

/**
 * markdown 图片：限制最大宽度并按真实比例回填，加载失败时降级为可读芯片。
 * 原生 img 断链会退化为无样式破图（尺寸随 alt 抖动），故统一包裹占位与兜底。
 * @param props 图片属性
 * @returns 占位容器内图片或失败芯片
 */
function MarkdownImage({ node: _node, src, alt, ...props }: MarkdownImageProps) {
	// info 加载态：error 降级为芯片，loading 保留固定占位高度避免布局跳动
	const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(src ? 'loading' : 'error');
	/** 加载成功：切换为按真实比例展示 */
	const handleLoad = useCallback(() => {
		setStatus('loaded');
	}, []);
	/** 加载失败：切换为兜底芯片，避免原生破图 */
	const handleError = useCallback(() => {
		setStatus('error');
	}, []);
	const description = alt || src || '';
	if (status === 'error') {
		return (
			<span className="ref-md-image is-error" title={src || description}>
				<span className="ref-md-image-alt">{description}</span>
			</span>
		);
	}
	return (
		<span className={`ref-md-image${status === 'loading' ? ' is-loading' : ''}`}>
			<img
				{...props}
				src={src}
				alt={alt ?? ''}
				className="ref-md-image-el"
				onLoad={handleLoad}
				onError={handleError}
			/>
		</span>
	);
}

/** markdown 表格属性（node 由 react-markdown 注入，不透传） */
type MarkdownTableProps = ComponentProps<'table'> & { node?: unknown };

/**
 * markdown 表格容器：窄宽度下横向滚动，避免列内容挤压正文。
 * @param props 表格属性
 * @returns 带横向滚动区的表格
 */
function MarkdownTable({ node: _node, children, ...props }: MarkdownTableProps) {
	const { t } = useI18n();
	return (
		<div
			className="ref-md-table-scroll"
			role="region"
			tabIndex={0}
			aria-label={t('agent.codeBlock.tableScrollHint')}
			title={t('agent.codeBlock.tableScrollHint')}
		>
			<table {...props}>{children}</table>
		</div>
	);
}

/** IDE markdown 元素覆盖：外部浏览器链接、隐藏空列表、表格滚动容器、图片占位兜底 */
const markdownComponents: ChatUiMarkdownComponents = {
	a: MarkdownAnchor,
	img: MarkdownImage,
	ul: ({ children, ...props }) => {
		const items = visibleMarkdownChildren(children);
		if (items.length === 0) {
			return null;
		}
		return <ul {...props}>{items}</ul>;
	},
	ol: ({ children, ...props }) => {
		const items = visibleMarkdownChildren(children);
		if (items.length === 0) {
			return null;
		}
		return <ol {...props}>{items}</ol>;
	},
	li: ({ children, ...props }) => {
		if (!hasVisibleMarkdownNode(children)) {
			return null;
		}
		return <li {...props}>{children}</li>;
	},
	hr: ({ ...props }) => <hr {...props} className="ref-md-hr" />,
	table: MarkdownTable,
};

/** 当前 Markdown 文档所属会话；供 fence HOC 使用官方会话标准套件。 */
const ChatMarkdownPluginScopeContext = createContext<{
	threadId: string | null;
	workspaceRoot: string | null;
	streaming: boolean;
}>({ threadId: null, workspaceRoot: null, streaming: false });

/**
 * IDE 围栏基础渲染器：承接共享内核解析出的语言与代码文本，
 * 分派 dynamic-ui 占位、大代码块 worker 高亮、URL 互链与普通代码头包裹。
 */
function renderIdeCodeFenceBase({
	language,
	code,
	codeClassName,
	preProps,
}: ChatUiCodeFenceRenderArgs): ReactNode {
	// dynamic-ui 围栏分流：language-dynamic-ui 代码块按上下文渲染占位卡或沙箱组件
	if (isDynamicUiFenceLanguage(codeClassName)) {
		return <DynamicUiFenceSlot content={code} />;
	}
	// info 围栏代码块 URL 互链：http(s) URL 渲染为整段锚点，长 URL 软换行后
	// 各视觉片段同属一个锚点（配合 .ref-md-root pre code a 的 anywhere 断行）
	const parts = code.includes('://') ? splitCodeTextByUrlParts(code) : null;
	if (!parts) {
		// info 大代码块 Shiki 高亮下沉 worker：仅带语言标识且超过阈值时接管，
		// info 其余围栏（小片段 / 含 URL 互链）保持原有纯文本渲染路径不变
		if (language && code.length >= MARKDOWN_SHIKI_MIN_CHARS) {
			return (
				<ShikiCodeFence
					code={code}
					lang={language}
					preProps={preProps}
					codeClassName={codeClassName}
					frame={(preNode) => (
						<ChatCodeFence lang={language} code={code}>
							{preNode}
						</ChatCodeFence>
					)}
				/>
			);
		}
		return (
			<ChatCodeFence lang={language} code={code}>
				<pre {...preProps}>
					<code className={codeClassName}>{code}</code>
				</pre>
			</ChatCodeFence>
		);
	}
	return (
		<ChatCodeFence lang={language} code={code}>
			<pre {...preProps}>
				<code className={codeClassName}>
					{parts.map((part, i) =>
						part.kind === 'url' ? (
							<a key={`u-${i}`} href={part.url} target="_blank" rel="noreferrer">
								{part.raw}
							</a>
						) : (
							<Fragment key={`t-${i}`}>{part.text}</Fragment>
						)
					)}
				</code>
			</pre>
		</ChatCodeFence>
	);
}

/** 官方 Markdown fence HOC 出口；无贡献时保持 IDE 基础代码块行为。 */
function IdePluginCodeFence(args: ChatUiCodeFenceRenderArgs): ReactNode {
	const scope = useContext(ChatMarkdownPluginScopeContext);
	const { t } = useI18n();
	const fallback = renderIdeCodeFenceBase(args);
	if (!scope.threadId || !args.language) {
		return fallback;
	}
	return (
		<PluginSlotOutlet
			slotId="conversation.chat.markdown.fence"
			context={{
				threadId: scope.threadId,
				workspaceRoot: scope.workspaceRoot,
				activeWorkflowId: null,
				t,
				slotKey: args.language,
			}}
			ownerProps={{
				lang: args.language,
				code: args.code,
				streaming: scope.streaming,
			}}
			fallback={fallback}
		/>
	);
}

/** IDE 围栏渲染器：基础实现外再叠官方 language-keyed HOC。 */
const ideCodeFenceRenderer: ChatUiCodeFenceRenderer = (args) => <IdePluginCodeFence {...args} />;
/** dynamic-ui 围栏展示模式：placeholder=分析/流式期间仅渲染占位卡；full=渲染完整沙箱组件 */
/** Markdown 文本中的绝对音视频路径内联预览（原始文本提取，避免反斜杠转义丢字符） */
function ChatMediaPathStrip({
	content,
	onOpenFile,
}: {
	content: string;
	onOpenFile?: (path: string) => void;
}) {
	const paths = useMemo(() => extractMediaPathsFromContent(content), [content]);
	if (paths.length === 0) {
		return null;
	}
	return <AgentMediaAttachments displayTargets={paths} onOpenFile={onOpenFile} />;
}

export const DynamicUiFenceModeContext = createContext<'full' | 'placeholder'>('full');

/** dynamic-ui 围栏渲染槽位属性：围栏 body（完整 widget HTML） */
type DynamicUiFenceSlotProps = { content: string };

/** dynamic-ui 围栏渲染槽位：按最近 Provider 的模式分派占位卡或完整可视化组件 */
function DynamicUiFenceSlot({ content }: DynamicUiFenceSlotProps) {
	const mode = useContext(DynamicUiFenceModeContext);
	// info widget 追问通道：经 App 根 ComposerActionsContext 的 onSendText 直接发送新用户消息
	const composerActions = useContext(ComposerActionsContext);
	const handleWidgetPrompt = useCallback(
		(prompt: string) => {
			composerActions?.onSendText?.(prompt);
		},
		[composerActions]
	);
	if (mode === 'placeholder') {
		return <AgentStreamingFenceCard lang={DYNAMIC_UI_FENCE_LANGUAGE} body="" />;
	}
	return <WidgetBlock content={content} onSendPrompt={handleWidgetPrompt} />;
}

function thinkingGroupRenderMeta(
	chunks: ThinkingSegment[],
	liveThoughtMeta: Props['liveThoughtMeta']
): { phase: 'thinking' | 'streaming' | 'done'; elapsedSeconds: number } {
	const fallbackPhase = liveThoughtMeta?.phase ?? 'thinking';
	const fallbackElapsed = liveThoughtMeta?.elapsedSeconds ?? 0;
	const startedAt = chunks.find((chunk) => typeof chunk.startedAt === 'number')?.startedAt;
	if (startedAt == null) {
		return { phase: fallbackPhase, elapsedSeconds: fallbackElapsed };
	}
	const lastChunk = chunks[chunks.length - 1];
	const endedAt =
		lastChunk?.endedAt ??
		[...chunks].reverse().find((chunk) => typeof chunk.endedAt === 'number')?.endedAt;
	const stillRunning = lastChunk?.endedAt == null;
	const endMs = stillRunning ? Date.now() : (endedAt ?? startedAt);
	return {
		phase: stillRunning ? fallbackPhase : 'done',
		elapsedSeconds: Math.max(0, (endMs - startedAt) / 1000),
	};
}

/**
 * 当前块（Explored 分组 / 思考块）之后是否已出现工具类块或收尾输出，
 * 用于回合未结束时提前把 head 上方的过程容器收成单行 summary。
 *
 * 注意：思考块之后只要见到“真正的输出”就该收起，因此 markdown / plan_todo /
 * file_changes 也算。Explored 分组与 markdown 之间常常正常并存（先搜索再说话），
 * 不能把 markdown 也算上 —— 该函数对两类块走分支。
 */
function unitFollowedByToolLikeWork(
	units: RenderUnit[],
	currentIndex: number,
	currentKind: 'activity_group' | 'thinking_group'
): boolean {
	for (let k = currentIndex + 1; k < units.length; k++) {
		const u = units[k]!;
		switch (u.type) {
			case 'diff':
			case 'command':
			case 'streaming_code':
			case 'file_edit':
			case 'tool_call':
			case 'activity':
			case 'sub_agent_markdown':
				return true;
			case 'markdown':
			case 'plan_todo':
			case 'file_changes':
				if (currentKind === 'thinking_group') {
					return true;
				}
				continue;
			case 'thinking_group':
			case 'activity_group':
			case 'outcome_marker':
				continue;
		}
	}
	return false;
}

// preflight / outcome 切分纯函数 + 配套辅助谓词已抽到 ./preflightSplit 以便独立单元测试，
// 这里 re-export 保持原有公共 API。
export { splitPreflightAndOutcome, preflightHasContent } from '../../utils/preflightSplit';
import { preflightHasContent, splitPreflightAndOutcome } from '../../utils/preflightSplit';
import { shouldRenderToolCallSegment } from '../../utils/toolCallSegmentGate';

/** 有 tool_input_delta 预览时，解析层也会生成 isStreaming 的 file_edit，避免与预览重复且保证预览优先显示 */
function dropParsedStreamingFileEditWhilePreview(
	segments: AssistantSegment[],
	hasPreview: boolean
): AssistantSegment[] {
	if (!hasPreview) return segments;
	return segments.filter((seg) => !(seg.type === 'file_edit' && seg.isStreaming));
}

type Props = {
	content: string;
	/** 当前消息所属 IDE 会话；Markdown fence 等插件槽据此绑定 retained session。 */
	threadId?: string | null;
	/** 历史消息思考纯文本（折叠块数据源；实时思考仍走 liveThoughtMeta 通道） */
	thinking?: string;
	agentUi?: boolean;
	planUi?: boolean;
	workspaceRoot?: string | null;
	onOpenAgentFile?: (
		relPath: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { diff?: string | null; allowReviewActions?: boolean }
	) => void;
	onRunCommand?: (cmd: string) => void;
	streamingToolPreview?: StreamingToolPreview | null;
	showAgentWorking?: boolean;
	/** 强制 dynamic-ui 围栏渲染模式：placeholder=占位卡（如 ACP 流式草稿区）；缺省按 showAgentWorking 分流 */
	dynamicUiMode?: 'full' | 'placeholder';
	hidePendingActivityTextCluster?: boolean;
	/** 对话错误气泡：强制易读配色并避免 Agent 解析路径漏字 */
	assistantBubbleVariant?: 'default' | 'error';
	/** 失败轮结构化错误信息（错误气泡据此展示类别标题与重置提示） */
	errorInfo?: ChatMessageErrorInfo;
	/** 实时回合块状态；与 showAgentWorking 同时为真且 blocks 非空时，优先走块渲染，避免整段 content 重解析 */
	liveAgentBlocksState?: LiveAgentBlocksState | null;
	liveThoughtMeta?: {
		phase: 'thinking' | 'streaming' | 'done';
		elapsedSeconds: number;
		streamingThinking?: string;
		tokenUsage?: TurnTokenUsage | null;
	} | null;
	revertedPaths?: ReadonlySet<string>;
	revertedChangeKeys?: ReadonlySet<string>;
	allowAgentFileActions?: boolean;
	skipPlanTodo?: boolean;
	/** 启用打字机效果：流式输出时对 markdown 文本做平滑逐字揭示 */
	typewriter?: boolean;
	/** 为最后一轮短回复补出的容器底部高度；挂在 markdown root 上，便于自动置底以容器底为准 */
	turnFocusFillPx?: number;
	/**
	 * 渲染范围：
	 * - `'all'`（默认，兼容老调用方）：preflight + outcome 都在本组件渲染（整段一起）。
	 * - `'preflight'`：仅渲染过程区（思考 / 搜索 / 解释 markdown），用于挂在用户气泡正下方。
	 * - `'outcome'`：仅渲染结果区（file_edit / diff / 收尾总结）等，用于 assistant 气泡正文。
	 */
	renderMode?: 'all' | 'preflight' | 'outcome';
	/** 回合已结束、只剩后台任务在跑：壳头改显示「后台任务运行中」而非转圈「正在思考…」 */
	awaitingAsyncWork?: boolean;
	/** 结束等待：取消该线程后台任务并收敛等待态（透传给过程区壳的停止入口） */
	onStopAwaitingAsyncWork?: () => void;
	preflightInstantToggle?: boolean;
	shouldInstantTogglePreflight?: () => boolean;
	onPreflightLayoutChange?: () => void;
	/** 请求诊断状态补充文案（如「流静默 138s」）：并入过程区壳头括号，不再单独成行 */
	preflightStatusNote?: string;
};

function InlineChevron({ open }: { open: boolean }) {
	return (
		<svg
			className={`ref-activity-inline-chevron-svg${open ? ' is-open' : ''}`}
			width="11"
			height="11"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.3"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			<path d="M9 6l6 6-6 6" />
		</svg>
	);
}

function ActivityLine({
	seg,
	t,
	onOpenAgentFile,
	showAgentWorking,
	hidePendingTextCluster = false,
}: {
	seg: Extract<AssistantSegment, { type: 'activity' }>;
	t: ReturnType<typeof useI18n>['t'];
	onOpenAgentFile?: Props['onOpenAgentFile'];
	showAgentWorking?: boolean;
	hidePendingTextCluster?: boolean;
}) {
	const readLink = seg.agentReadLink;
	const openHintRaw = t('agent.activity.readOpenEditor');
	const openHint =
		openHintRaw === 'agent.activity.readOpenEditor'
			? 'Open in editor and highlight this range'
			: openHintRaw;
	/** read 结果分流视图：图片交给媒体附件，Markdown 交给结果卡单元 */
	const readView = useMemo(
		() =>
			seg.resultKind === 'read'
				? resolveReadResultView({
						...(seg.agentReadLink?.path ? { path: seg.agentReadLink.path } : {}),
						...(seg.readContentType !== undefined
							? { contentType: seg.readContentType }
							: {}),
						lines: seg.resultLines ?? [],
						...(seg.mediaPath !== undefined ? { mediaPath: seg.mediaPath } : {}),
						...(seg.displayTargets !== undefined
							? { displayTargets: seg.displayTargets }
							: {}),
						...(seg.mediaWidth !== undefined ? { width: seg.mediaWidth } : {}),
						...(seg.mediaHeight !== undefined ? { height: seg.mediaHeight } : {}),
					})
				: null,
		[
			seg.resultKind,
			seg.agentReadLink?.path,
			seg.readContentType,
			seg.resultLines,
			seg.mediaPath,
			seg.displayTargets,
			seg.mediaWidth,
			seg.mediaHeight,
		],
	);
	/** read 图片元信息：仅在图片分流命中时提供给媒体附件 */
	const readImage = readView?.kind === 'image' ? readView.image : null;
	const hasResultCard = Boolean(
		seg.resultLines &&
			seg.resultKind &&
			(seg.resultLines.length > 0 ||
				seg.resultKind === 'search' ||
				readView?.kind === 'markdown') &&
			readView?.kind !== 'image',
	);
	/** 网页搜索详情：存在时展开体内渲染来源专用卡 */
	const hasWebSearch = Boolean(seg.webSearch);
	const hasExpandableBody = Boolean(seg.detail || hasResultCard || hasWebSearch);
	const shouldHideWorkingTextCluster =
		hidePendingTextCluster && showAgentWorking && !hasExpandableBody;
	const [expandedBody, setExpandedBody] = useState(false);
	const onToggleBody = useCallback(() => setExpandedBody((v) => !v), []);
	const onToggleKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			onToggleBody();
		}
	}, [onToggleBody]);

	if (shouldHideWorkingTextCluster && !seg.summary) {
		return null;
	}

	return (
		<div
			className={`ref-agent-activity ref-agent-activity--${seg.status}${seg.nestParent ? ' ref-agent-activity--nested' : ''}`}
			style={
				seg.nestParent
					? { marginLeft: Math.min(12 + ((seg.nestDepth ?? 1) - 1) * 10, 40) }
					: undefined
			}
		>
			<div
				className={`ref-agent-activity-main${hasExpandableBody ? ' ref-agent-activity-main--toggle' : ''}`}
				role={hasExpandableBody ? 'button' : undefined}
				tabIndex={hasExpandableBody ? 0 : undefined}
				aria-expanded={hasExpandableBody ? expandedBody : undefined}
				aria-label={hasExpandableBody ? (expandedBody ? '收起详情' : '展开详情') : undefined}
				onClick={hasExpandableBody ? onToggleBody : undefined}
				onKeyDown={hasExpandableBody ? onToggleKeyDown : undefined}
			>
				<span className="ref-agent-activity-dot" aria-hidden />
				{hasExpandableBody ? (
					<span className="ref-agent-activity-inline">
						{readLink && onOpenAgentFile ? (
							<button
								type="button"
								className="ref-agent-activity-ref-link"
								title={openHint}
								onClick={(e) => {
									e.stopPropagation();
									onOpenAgentFile(
										readLink.path,
										readLink.startLine,
										readLink.endLine
									);
								}}
							>
								{seg.text}
							</button>
						) : (
							<span className="ref-agent-activity-text">{seg.text}</span>
							)}
						<span
							className={`ref-activity-inline-chevron${expandedBody ? ' is-open' : ''}`}
							aria-hidden
						>
							<InlineChevron open={expandedBody} />
						</span>
						{seg.summary ? (
							<span className="ref-agent-activity-summary">{seg.summary}</span>
						) : null}
					</span>
				) : (
					<>
						{shouldHideWorkingTextCluster ? null : (
							<span className="ref-agent-activity-text-cluster">
								{readLink && onOpenAgentFile ? (
									<button
										type="button"
										className="ref-agent-activity-ref-link"
										title={openHint}
										onClick={(e) => {
											e.stopPropagation();
											onOpenAgentFile(
												readLink.path,
												readLink.startLine,
												readLink.endLine
											);
										}}
									>
										{seg.text}
									</button>
								) : (
									<span className="ref-agent-activity-text">{seg.text}</span>
								)}
							</span>
						)}
						{seg.summary ? (
							<span className="ref-agent-activity-summary">{seg.summary}</span>
						) : null}
					</>
				)}
			</div>
			{/* info 媒体产物（图片读取等）：字段存在时展示，缺失时不渲染 */}
			<AgentMediaAttachments
				mediaPath={seg.mediaPath}
				displayTargets={seg.displayTargets}
				{...(readImage && readImage.width !== undefined ? { width: readImage.width } : {})}
				{...(readImage && readImage.height !== undefined ? { height: readImage.height } : {})}
				onOpenFile={onOpenAgentFile ? (path) => onOpenAgentFile(path) : undefined}
			/>
			{hasExpandableBody ? (
				<AnimatedHeightReveal open={expandedBody}>
					{seg.detail ? (
						<pre className="ref-agent-activity-detail">{seg.detail}</pre>
					) : null}
					{hasResultCard || hasWebSearch ? (
						<Suspense fallback={null}>
							<AgentResultCard
								lines={seg.resultLines ?? []}
								kind={seg.resultKind ?? 'plain'}
								readSourcePath={seg.agentReadLink?.path}
								readContentType={seg.readContentType}
								enableReadContentSplit
								onOpenFile={onOpenAgentFile}
								diagnostics={seg.diagnostics}
								readDetails={seg.readDetails}
								webSearch={seg.webSearch}
								animateLineReveal={showAgentWorking}
								forceExpanded
								hideToggleChrome
							/>
						</Suspense>
					) : null}
				</AnimatedHeightReveal>
			) : null}
		</div>
	);
}

/** IDE 围栏渲染注册表：模块级单例，避免每次渲染新建对象触发子组件失效 */
const IDE_CODE_FENCE_RENDERERS: ChatUiMarkdownRenderers<IdeMarkdownBlock> = {
	codeFence: ideCodeFenceRenderer,
};

const TypewriterMd = memo(function TypewriterMd({
	text,
	enabled,
	agentStreaming = false,
}: {
	text: string;
	enabled: boolean;
	/** 回合仍在流式产出：尾块每次变化，仅增量解析不入块缓存 */
	agentStreaming?: boolean;
}) {
	const display = useTypewriter(text, enabled);
	const colorScheme = useDomColorScheme();
	// info 块拆分状态跨 tick 延续，追加文本只扫描增量，避免每个 delta 全量重解析
	const blocksStateRef = useRef<MarkdownBlocksState>(createMarkdownBlocksState());
	const blocks = useMemo(() => {
		const next = advanceMarkdownBlocks(blocksStateRef.current, display);
		blocksStateRef.current = next;
		return getMarkdownBlocks(next);
	}, [display]);
	// info 单段 markdown 渲染：统一委托共享内核，注入 IDE 围栏代码渲染器
	const renderMarkdown = useCallback(
		(source: string) => (
			<Markdown
				bare
				content={source}
				markdownComponents={markdownComponents}
				renderers={IDE_CODE_FENCE_RENDERERS}
			/>
		),
		[]
	);
	// info 已定稿块按「源文本 + 明暗主题」复用已解析节点，主题切换自然失效
	const renderFrame = useCallback(
		(source: string, sourceHash?: string) =>
			resolveMarkdownFrame({
				source,
				colorScheme,
				sourceHash,
				render: () => renderMarkdown(source),
			}),
		[colorScheme, renderMarkdown]
	);
	// info 打字机/流式期间尾块持续变化，只做增量解析；定稿后尾块也进入缓存
	const tail =
		!enabled && !agentStreaming ? renderFrame(blocks.liveTail) : renderMarkdown(blocks.liveTail);
	if (blocks.stableBlocks.length === 0) {
		return <>{tail}</>;
	}
	return (
		<>
			{blocks.stableBlocks.map((block, index) => (
				<Fragment key={`md-block-${index}`}>
					{renderFrame(block, blocks.stableHashes[index])}
				</Fragment>
			))}
			{tail}
		</>
	);
});

const ChatMarkdownImpl = memo(function ChatMarkdown({
	content: rawContent,
	thinking,
	agentUi = false,
	planUi = false,
	workspaceRoot,
	onOpenAgentFile,
	onRunCommand,
	streamingToolPreview,
	showAgentWorking = false,
	dynamicUiMode,
	hidePendingActivityTextCluster: forceHidePendingActivityTextCluster = false,
	liveAgentBlocksState = null,
	liveThoughtMeta = null,
	assistantBubbleVariant = 'default',
	errorInfo,
	revertedPaths,
	revertedChangeKeys,
	allowAgentFileActions = false,
	skipPlanTodo = false,
	renderMode = 'all',
	awaitingAsyncWork = false,
	onStopAwaitingAsyncWork,
	preflightInstantToggle = false,
	shouldInstantTogglePreflight,
	onPreflightLayoutChange,
	preflightStatusNote,
	typewriter = false,
	turnFocusFillPx = 0,
}: Props) {
	const { t } = useI18n();
	// info 历史/兜底展示：剥离模型协议泄漏（DSML 调用块、句首控制标记）
	const content = useMemo(() => stripProtocolLeaksForDisplay(rawContent), [rawContent]);

	const forcePlainMarkdown = assistantBubbleVariant === 'error';
	const agentMarkdown = agentUi && !forcePlainMarkdown;
	// info 历史消息思考正文（渲染层折叠块数据源；空串视为无思考）
	const historyThinking = thinking?.trim() ?? '';

	const useLiveBlockRender =
		agentMarkdown &&
		showAgentWorking &&
		(liveThoughtMeta != null ||
			(liveAgentBlocksState != null && liveAgentBlocksState.blocks.length > 0));

	/**
	 * 将 content 解析与 streamingToolPreview 拆开：
	 * content 解析涉及全量 tool 协议扫描，开销较大；
	 * streamingToolPreview 变化极频繁（每个 tool_input_delta 都触发），
	 * 拆分后 preview 变化只需做轻量合并，避免阻塞 React 渲染导致流式卡片被跳过。
	 *
	 * 正文解析必须用当前 content：useDeferredValue 会在高优先级更新后短暂保留旧值，
	 * 若旧值为空则 segment 结果为空，对话错误等短消息会出现「有气泡无字」。
	 *
	 * Live blocks 主路径下不再对整段 content 做 segmentAssistantContentUnified，也不合并 streamingToolPreview（块内已含）。
	 */
	const parseInput = content;
	const parsedSegments = useMemo(() => {
		if (!agentMarkdown) return [] as AssistantSegment[];
		const t0 = performance.now();
		if (useLiveBlockRender && liveAgentBlocksState) {
			const result = liveBlocksToAssistantSegmentsIncremental(liveAgentBlocksState, t);
			if (isDevEnv) {
				const elapsed = performance.now() - t0;
				if (elapsed > 8) {
					debugLog(
						`[ChatMarkdown] parsedSegments (live blocks): ${elapsed.toFixed(1)}ms, blocks=${liveAgentBlocksState.blocks.length}, segs=${result.length}`
					);
				}
			}
			return result;
		}
		const result = segmentAssistantContentUnified(parseInput, { t, planUi });
		if (isDevEnv) {
			const elapsed = performance.now() - t0;
			if (elapsed > 8) {
				debugLog(
					`[ChatMarkdown] parsedSegments: ${elapsed.toFixed(1)}ms, contentLen=${content.length}, segs=${result.length}`
				);
			}
		}
		return result;
	}, [agentMarkdown, useLiveBlockRender, liveAgentBlocksState, parseInput, t, planUi, content.length]);

	const renderSegments = useMemo(() => {
		if (!agentMarkdown) {
			return [] as AssistantSegment[];
		}
		const filtered = dropParsedStreamingFileEditWhilePreview(
			parsedSegments,
			!useLiveBlockRender && streamingToolPreview != null
		);
		const streamingSegments = useLiveBlockRender
			? ([] as AssistantSegment[])
			: buildStreamingToolSegments(streamingToolPreview, { t });
		const segs: AssistantSegment[] = [...filtered, ...streamingSegments];
		// info 历史思考折叠块：实时思考通道无内容时用持久化 thinking 补位（历史已完成，计时归零）
		if (
			historyThinking &&
			!liveThoughtMeta?.streamingThinking?.trim() &&
			!segs.some((s) => s.type === 'thinking' && s.text.trim().length > 0)
		) {
			segs.unshift({
				type: 'thinking',
				id: 'history-thinking',
				text: historyThinking,
				startedAt: 0,
				endedAt: 0,
			});
		}
		if (
			useLiveBlockRender &&
			liveThoughtMeta &&
			!segs.some((s) => s.type === 'thinking')
		) {
			segs.unshift({
				type: 'thinking',
				id: 'live-thinking-fallback',
				text: liveThoughtMeta.streamingThinking ?? '',
			});
		}
		const hasPendingTail =
			segs.some((s) => s.type === 'activity' && s.status === 'pending') ||
			streamingToolPreview != null;
		if (showAgentWorking && !hasPendingTail && !segs.some((s) => s.type === 'thinking')) {
			segs.push({
				type: 'activity',
				text: t('agent.working'),
				status: 'pending',
			});
		}
		return segs;
	}, [agentMarkdown, parsedSegments, t, streamingToolPreview, showAgentWorking, useLiveBlockRender, liveThoughtMeta, historyThinking]);

	const renderUnits = useMemo(() => {
		const out: RenderUnit[] = [];
		for (const seg of renderSegments) {
			if (seg.type !== 'thinking') {
				out.push(seg);
				continue;
			}
			const last = out[out.length - 1];
			if (last?.type === 'thinking_group') {
				last.chunks.push(seg);
			} else {
				out.push({ type: 'thinking_group', chunks: [seg] });
			}
		}
		return out;
	}, [renderSegments]);
	// 注意：以下 useMemo 必须在所有条件 return 之前调用，否则违反 Hooks 顺序。
	// 切分只取决于单元类型、位置与回合是否进行中：流式期间未收到 marker 时收尾正文先留壳，
	// 回合结束或 marker 到达后再外置到正文区；用户澄清始终外置兜底。
	const { preflight, outcome } = useMemo(
		() => splitPreflightAndOutcome(renderUnits, { liveTurn: showAgentWorking }),
		[renderUnits, showAgentWorking]
	);
	// 块构建缓存：同一渲染单元引用且门控条件未变时复用上次块列表，避免心跳重渲染重复构建
	const ideBlocksCacheRef = useRef<{
		units: RenderUnit[];
		renderUnits: RenderUnit[];
		insideShell: boolean;
		skipPlanTodo: boolean;
		hidePendingActivityTextCluster: boolean;
		showAgentWorking: boolean;
		useLiveBlockRender: boolean;
		streamingToolPreview?: StreamingToolPreview | null;
		blocks: IdeMarkdownBlock[];
	} | null>(null);
	const hidePendingActivityTextCluster =
		showAgentWorking &&
		(
			forceHidePendingActivityTextCluster ||
			streamingToolPreview != null ||
			(liveAgentBlocksState?.blocks.length ?? 0) > 0
		);
	const rootTurnFocusFillPxAttr =
		turnFocusFillPx > 0 ? String(Math.max(0, turnFocusFillPx)) : undefined;
	const rootTurnFocusFillStyle =
		turnFocusFillPx > 0 ? { paddingBottom: `${Math.max(0, turnFocusFillPx)}px` } : undefined;
	// info 非 agent 渲染路径的思考折叠块（错误气泡保持纯错误文案，不混入思考）
	const historyThoughtNode =
		historyThinking && !forcePlainMarkdown ? (
			<ComposerThoughtBlock
				phase="done"
				elapsedSeconds={0}
				chunks={[{ id: 'history-thinking', text: historyThinking }]}
			/>
		) : null;
	// info 输出中（流式或打字机未结束）可视化围栏恒渲染骨架占位卡，回合结束才渲染沙箱组件，避免逐帧重建闪烁
	const dynamicUiFenceMode =
		dynamicUiMode ?? (showAgentWorking || typewriter ? 'placeholder' : 'full');

	// 错误气泡注册表：非 agent 路径同样通过共享内核分发错误卡
	const errorRenderers: ChatUiMarkdownRenderers<IdeMarkdownBlock> = {
		error: (block) => <AgentErrorBubble content={block.data.errorText ?? ''} error={errorInfo} />,
	};
	/** 渲染错误气泡（经共享内核 error 渲染键分发） */
	const renderErrorBubble = (text: string): ReactNode => (
		<Markdown<IdeMarkdownBlock>
			bare
			blocks={[
				{
					kind: 'error',
					id: 'error',
					data: { insideShell: false, thinkingFollowing: false, activityFollowing: false, errorText: text },
				},
			]}
			renderers={errorRenderers}
		/>
	);

	if (!agentMarkdown) {
		// info 协议原文防御：failed/error 变体等非 agent 渲染路径收到包络时改渲染可读文本，防 JSON 直出
		const envelopeText = readableTextFromRawEnvelope(content);
		if (envelopeText !== null) {
			const envelopeClass =
				assistantBubbleVariant === 'error'
					? `ref-md-root ref-md-root--chat-error${agentUi ? ' ref-md-root--agent-chat' : ''}`
					: 'ref-md-root';
			return (
				<div
					className={envelopeClass}
					data-turn-focus-fill-px={rootTurnFocusFillPxAttr}
					style={rootTurnFocusFillStyle}
				>
					{historyThoughtNode}
					{assistantBubbleVariant === 'error' ? (
						renderErrorBubble(envelopeText || t('agent.emptyStructuredReply'))
					) : (
						<TypewriterMd
							text={envelopeText || t('agent.emptyStructuredReply')}
							enabled={false}
							agentStreaming={showAgentWorking}
						/>
					)}
				</div>
			);
		}
		const plainClass =
			assistantBubbleVariant === 'error'
				? `ref-md-root ref-md-root--chat-error${agentUi ? ' ref-md-root--agent-chat' : ''}`
				: 'ref-md-root';
		return (
			<DynamicUiFenceModeContext.Provider value={dynamicUiFenceMode}>
				<div
					className={plainClass}
					data-turn-focus-fill-px={rootTurnFocusFillPxAttr}
					style={rootTurnFocusFillStyle}
				>
					{historyThoughtNode}
					{assistantBubbleVariant === 'error' ? (
						renderErrorBubble(content)
					) : (
						<TypewriterMd text={content} enabled={typewriter} agentStreaming={showAgentWorking} />
					)}
					<ChatMediaPathStrip
						content={content}
						onOpenFile={
							onOpenAgentFile ? (path) => onOpenAgentFile(path) : undefined
						}
					/>
				</div>
			</DynamicUiFenceModeContext.Provider>
		);
	}

	const agentRootClass = 'ref-md-root ref-md-root--agent-chat';

	/**
	 * 构建 IDE 内容块：把渲染单元映射为共享内核可分发的块，
	 * 并把壳内上下文、设备投影与调试视图等宿主信息固化到载荷中。
	 */
	const buildIdeBlocks = (units: RenderUnit[], insideShell: boolean): IdeMarkdownBlock[] => {
		// 命中缓存：单元引用与影响块内容的条件均未变化时直接复用
		const cached = ideBlocksCacheRef.current;
		if (
			cached &&
			cached.units === units &&
			cached.renderUnits === renderUnits &&
			cached.insideShell === insideShell &&
			cached.skipPlanTodo === skipPlanTodo &&
			cached.hidePendingActivityTextCluster === hidePendingActivityTextCluster &&
			cached.showAgentWorking === showAgentWorking &&
			cached.useLiveBlockRender === useLiveBlockRender &&
			cached.streamingToolPreview === streamingToolPreview
		) {
			return cached.blocks;
		}
		// 输出块列表
		const out: IdeMarkdownBlock[] = [];
		units.forEach((unit, index) => {
			// 块基础载荷
			const baseData: IdeBlockData = {
				insideShell,
				thinkingFollowing: false,
				activityFollowing: false,
			};
			// 块唯一标识
			const blockId = `u-${index}`;
			switch (unit.type) {
				case 'markdown':
					out.push({ kind: 'markdown', id: blockId, data: { ...baseData, unit } });
					out.push({ kind: 'media', id: `${blockId}-media`, data: { ...baseData, unit } });
					break;
				case 'thinking_group':
					out.push({
						kind: 'thinking',
						id: unit.chunks[0]?.id ?? `thinking-${index}`,
						data: {
							...baseData,
							unit,
							thinkingFollowing: unitFollowedByToolLikeWork(renderUnits, index, 'thinking_group'),
						},
					});
					break;
				case 'diff':
					out.push({ kind: 'diff', id: blockId, data: { ...baseData, unit } });
					break;
				case 'command':
					out.push({ kind: 'command', id: blockId, data: { ...baseData, unit } });
					break;
				case 'streaming_code':
					out.push({ kind: 'streamingCode', id: blockId, data: { ...baseData, unit } });
					break;
				case 'dynamic_ui':
					out.push({ kind: 'widget', id: blockId, data: { ...baseData, unit } });
					break;
				case 'file_edit':
					out.push({ kind: 'edit', id: blockId, data: { ...baseData, unit } });
					break;
				case 'activity_group':
					out.push({
						kind: 'activityGroup',
						id: blockId,
						data: {
							...baseData,
							unit,
							activityFollowing: unitFollowedByToolLikeWork(renderUnits, index, 'activity_group'),
						},
					});
					break;
				case 'activity':
					out.push({ kind: 'activity', id: blockId, data: { ...baseData, unit } });
					break;
				case 'tool_call': {
					// info 渲染门抽为纯函数（utils/toolCallSegmentGate）：
					// info live blocks 路径不丢弃；文本 marker 路径仅在与流式预览同工具重复时抑制，
					// info 否则 tool_call 到达（预览清除）到 tool_result 之间执行期 UI 空窗
					if (
						!shouldRenderToolCallSegment({
							hidePendingActivityTextCluster,
							showAgentWorking,
							useLiveBlockRender,
							previewMatchesTool:
								streamingToolPreview != null &&
								!useLiveBlockRender &&
								streamingToolPreview.name === unit.name,
						})
					) {
						break;
					}
					// info 设备调用投影：优先结果 details.xdev；缺失时从工具调用参数投影
					const xdev = extractXdevDispatch(unit as unknown) ?? deriveXdevFromCall(unit.name, unit.args);
					if (xdev) {
						out.push({ kind: 'xdev', id: blockId, data: { ...baseData, unit, xdev } });
						break;
					}
					// info debug（DAP）专用卡：按 action 分组结构化展示（构造失败回落通用工具卡）
					const debugBlock = buildDebugViewBlockFromToolCall(unit);
					if (debugBlock) {
						out.push({ kind: 'debug', id: blockId, data: { ...baseData, unit, debugBlock } });
						break;
					}
					out.push({ kind: 'toolCard', id: blockId, data: { ...baseData, unit } });
					break;
				}
				case 'plan_todo':
					if (!skipPlanTodo) {
						out.push({ kind: 'planTodo', id: blockId, data: { ...baseData, unit } });
					}
					break;
				case 'file_changes':
				case 'sub_agent_markdown':
				case 'outcome_marker':
					break;
			}
		});
		// 记录本次构建结果，后续同输入直接复用
		ideBlocksCacheRef.current = {
			units,
			renderUnits,
			insideShell,
			skipPlanTodo,
			hidePendingActivityTextCluster,
			showAgentWorking,
			useLiveBlockRender,
			streamingToolPreview,
			blocks: out,
		};
		return out;
	};

	/**
	 * IDE 块渲染注册表：全部专属卡片在此注入，通用 markdown 交给共享内核。
	 */
	const ideRenderers: ChatUiMarkdownRenderers<IdeMarkdownBlock> = {
		// 过程区壳：容器与子块均通过注册表注入
		preflight: (block) => {
			const config = block.data.preflightConfig;
			const childrenBlocks = block.data.preflightBlocks;
			if (!config || !childrenBlocks) return null;
			return (
				<AgentPreflightShell
					liveTurn={config.liveTurn}
					hasOutcome={config.hasOutcome}
					hasBody={config.hasBody}
					awaitingAsyncWork={config.awaitingAsyncWork}
					onStopAwaitingAsyncWork={config.onStopAwaitingAsyncWork}
					phase={config.phase}
					statusNote={config.statusNote}
					tokenUsage={config.tokenUsage}
					instantToggle={config.instantToggle}
					shouldInstantToggle={config.shouldInstantToggle}
					onLayoutChange={config.onLayoutChange}
				>
					<Markdown<IdeMarkdownBlock> bare blocks={childrenBlocks} renderers={ideRenderers} />
				</AgentPreflightShell>
			);
		},
		// 正文 markdown：打字机 + 增量块缓存
		markdown: (block) => {
			const unit = block.data.unit;
			if (unit?.type !== 'markdown') return null;
			return <TypewriterMd text={unit.text} enabled={typewriter} agentStreaming={showAgentWorking} />;
		},
		// 媒体附件：正文中的绝对音视频路径内联预览
		media: (block) => {
			const unit = block.data.unit;
			if (unit?.type !== 'markdown') return null;
			return (
				<ChatMediaPathStrip
					content={unit.text}
					onOpenFile={onOpenAgentFile ? (path) => onOpenAgentFile(path) : undefined}
				/>
			);
		},
		// 思考块：壳内走轻量条目，壳外走完整折叠块
		thinking: (block) => {
			const unit = block.data.unit;
			if (unit?.type !== 'thinking_group') return null;
			const thoughtMeta = thinkingGroupRenderMeta(unit.chunks, liveThoughtMeta);
			// 思考块内容
			const chunks = unit.chunks.map((chunk) => ({ id: chunk.id, text: chunk.text }));
			if (block.data.insideShell) {
				return (
					<PreflightThinkingItem
						phase={thoughtMeta.phase}
						elapsedSeconds={thoughtMeta.elapsedSeconds}
						chunks={chunks}
						streamingThinking={liveThoughtMeta?.streamingThinking ?? ''}
					/>
				);
			}
			return (
				<ComposerThoughtBlock
					phase={thoughtMeta.phase}
					elapsedSeconds={thoughtMeta.elapsedSeconds}
					chunks={chunks}
					streamingThinking={liveThoughtMeta?.streamingThinking ?? ''}
					tokenUsage={thoughtMeta.phase === 'done' ? liveThoughtMeta?.tokenUsage : undefined}
					followingToolLikeWork={block.data.thinkingFollowing}
				/>
			);
		},
		// 差异卡
		diff: (block) => {
			const unit = block.data.unit;
			if (unit?.type !== 'diff') return null;
			return <AgentDiffCard diff={unit.diff} workspaceRoot={workspaceRoot} onOpenFile={onOpenAgentFile} />;
		},
		// 命令卡
		command: (block) => {
			const unit = block.data.unit;
			if (unit?.type !== 'command') return null;
			return (
				<AgentCommandCard
					lang={unit.lang}
					body={unit.body}
					onRun={onRunCommand ? () => onRunCommand(unit.body) : undefined}
				/>
			);
		},
		// 流式围栏：可视化围栏渐进渲染，其余围栏走流式占位卡
		streamingCode: (block) => {
			const unit = block.data.unit;
			if (unit?.type !== 'streaming_code') return null;
			if (unit.lang === DYNAMIC_UI_FENCE_LANGUAGE && dynamicUiFenceMode === 'full') {
				return <WidgetStreamingBlock content={unit.body} />;
			}
			return <AgentStreamingFenceCard lang={unit.lang} body={unit.body} />;
		},
		// 可视化组件块
		widget: (block) => {
			const unit = block.data.unit;
			if (unit?.type !== 'dynamic_ui') return null;
			return <DynamicUiFenceSlot content={unit.content} />;
		},
		// 文件编辑卡：按回滚标记展示已回退态
		edit: (block) => {
			const unit = block.data.unit;
			if (unit?.type !== 'file_edit') return null;
			const changeKey = fileEditChangeKey(unit);
			const isReverted =
				Boolean(revertedPaths?.has(unit.path)) ||
				Boolean(changeKey && revertedChangeKeys?.has(changeKey));
			return (
				<AgentEditCard
					edit={unit}
					isReverted={isReverted}
					allowReviewActions={allowAgentFileActions}
					onOpenFile={onOpenAgentFile}
				/>
			);
		},
		// 活动分组：壳内摊平为独立活动行，壳外走分组折叠卡
		activityGroup: (block) => {
			const unit = block.data.unit;
			if (unit?.type !== 'activity_group') return null;
			if (block.data.insideShell) {
				return (
					<Fragment>
						{unit.items.map((item, j) => (
							<ActivityLine
								key={`${block.id ?? 'u'}-${j}`}
								seg={item}
								t={t}
								onOpenAgentFile={onOpenAgentFile}
								showAgentWorking={showAgentWorking}
								hidePendingTextCluster={hidePendingActivityTextCluster}
							/>
						))}
					</Fragment>
				);
			}
			return (
				<AgentActivityGroup
					group={unit}
					onOpenFile={onOpenAgentFile}
					liveTurn={showAgentWorking}
					animateLineReveal={showAgentWorking}
					insideShell={false}
					followingToolLikeWork={block.data.activityFollowing}
				/>
			);
		},
		// 单条活动行
		activity: (block) => {
			const unit = block.data.unit;
			if (unit?.type !== 'activity') return null;
			return (
				<ActivityLine
					seg={unit}
					t={t}
					onOpenAgentFile={onOpenAgentFile}
					showAgentWorking={showAgentWorking}
					hidePendingTextCluster={hidePendingActivityTextCluster}
				/>
			);
		},
		// 设备调用卡
		xdev: (block) => {
			const unit = block.data.unit;
			const xdev = block.data.xdev;
			if (unit?.type !== 'tool_call' || !xdev) return null;
			return (
				<XdevToolCallCard
					xdev={xdev}
					status={unit.success === undefined ? 'pending' : unit.success ? 'ok' : 'err'}
				/>
			);
		},
		// 调试卡
		debug: (block) => {
			const debugBlock = block.data.debugBlock;
			if (!debugBlock) return null;
			return <AgentDebugCard block={{ ...debugBlock, id: block.id ?? 'debug' }} />;
		},
		// 通用工具卡
		toolCard: (block) => {
			const unit = block.data.unit;
			if (unit?.type !== 'tool_call') return null;
			return (
				<AgentToolCard
					segment={unit}
					onOpenFile={
						onOpenAgentFile ? (path, revealLine) => onOpenAgentFile(path, revealLine) : undefined
					}
				/>
			);
		},
		// 计划待办列表
		planTodo: (block) => {
			const unit = block.data.unit;
			if (unit?.type !== 'plan_todo') return null;
			return (
				<div className="ref-plan-review-todos">
					<div className="ref-plan-review-todos-head">
						<span>
							{t('plan.review.todo', {
								done: unit.todos.filter((td) => td.status === 'completed').length,
								total: unit.todos.length,
							})}
						</span>
					</div>
					<div className="ref-plan-review-todos-list">
						{unit.todos.map((todo) => {
							const done = todo.status === 'completed';
							const active = todo.status === 'in_progress';
							return (
								<div
									key={todo.id}
									className={`ref-plan-todo ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}
								>
									{active ? (
										<span className="ref-plan-todo-spinner" aria-hidden />
									) : (
										<svg
											className="ref-plan-todo-check"
											width="16"
											height="16"
											viewBox="0 0 16 16"
											fill="none"
											aria-hidden
										>
											<rect
												x="1"
												y="1"
												width="14"
												height="14"
												rx="3"
												stroke="currentColor"
												strokeWidth="1.5"
												fill={done ? 'currentColor' : 'none'}
											/>
											{done ? (
												<path
													d="M4.5 8l2.5 2.5 4.5-5"
													stroke="var(--void-bg-0)"
													strokeWidth="1.8"
													strokeLinecap="round"
													strokeLinejoin="round"
												/>
											) : null}
										</svg>
									)}
									<span className="ref-plan-todo-text">
										{active && todo.activeForm ? todo.activeForm : todo.content}
									</span>
								</div>
							);
						})}
					</div>
				</div>
			);
		},
		// 错误气泡
		error: (block) => <AgentErrorBubble content={block.data.errorText ?? ''} error={errorInfo} />,
	};

	const hasOutcome = outcome.some((u) => {
		// outcome_marker 自身不可见，单独存在不算「有 outcome」
		if (u.type === 'outcome_marker') return false;
		if (u.type === 'markdown') return u.text.trim().length > 0;
		return true;
	});
	// 壳内是否有可展开的过程内容：只认壳内实际可渲染的块，空思考 / 被跳过的块不渲染空壳
	const hasPreflightShellContent = preflightHasContent(preflight, { skipPlanTodo });

	if (renderMode === 'preflight') {
		// info 流式期间壳恒在（即使过程内容尚未到达）：壳头承载「正在思考（状态补充）」，
		// info 让收起/展开与请求状态始终有落点；非流式仅在有过程内容时渲染，避免历史空壳。
		if (!hasPreflightShellContent && !showAgentWorking) return null;
		// 过程区壳块：壳配置与壳内子块均通过注册表注入
		const preflightShellBlock: IdeMarkdownBlock = {
			kind: 'preflight',
			id: 'preflight-shell',
			data: {
				insideShell: false,
				thinkingFollowing: false,
				activityFollowing: false,
				preflightBlocks: buildIdeBlocks(preflight, true),
				preflightConfig: {
					liveTurn: showAgentWorking,
					hasOutcome,
					hasBody: hasPreflightShellContent,
					awaitingAsyncWork,
					phase: liveThoughtMeta?.phase ?? (showAgentWorking ? 'thinking' : 'done'),
					tokenUsage: liveThoughtMeta?.tokenUsage ?? null,
					instantToggle: preflightInstantToggle,
					statusNote: preflightStatusNote,
					shouldInstantToggle: shouldInstantTogglePreflight,
					onLayoutChange: onPreflightLayoutChange,
					onStopAwaitingAsyncWork,
				},
			},
		};
		// info 分析期可视化组件恒为占位卡：preflight 段不渲染沙箱 iframe，避免流式期间闪动
		return (
			<DynamicUiFenceModeContext.Provider value="placeholder">
				<div
					className={agentRootClass}
					data-turn-focus-fill-px={rootTurnFocusFillPxAttr}
					style={rootTurnFocusFillStyle}
				>
					<Markdown<IdeMarkdownBlock>
						bare
						blocks={[preflightShellBlock]}
						renderers={ideRenderers}
					/>
				</div>
			</DynamicUiFenceModeContext.Provider>
		);
	}

	if (renderMode === 'outcome') {
		if (!hasOutcome) {
			// info 回合已结束且无 outcome：不渲染带填充高度的占位块，否则末轮会留下一大片空白
			// info 流式期间保留占位块（填充高度用于稳定布局，避免 outcome 到达时跳动）
			if (!showAgentWorking) {
				return null;
			}
			return (
				<div
					className={agentRootClass}
					data-turn-focus-fill-px={rootTurnFocusFillPxAttr}
					style={rootTurnFocusFillStyle}
				/>
			);
		}
		if (outcome.length === 1 && outcome[0]!.type === 'markdown') {
			// info 单 markdown 段：输出中可视化围栏渲染占位卡，回合结束才渲染完整组件
			return (
				<DynamicUiFenceModeContext.Provider value={dynamicUiFenceMode}>
					<div
						className={agentRootClass}
						data-turn-focus-fill-px={rootTurnFocusFillPxAttr}
						style={rootTurnFocusFillStyle}
					>
						<TypewriterMd
							text={outcome[0]!.text}
							enabled={typewriter}
							agentStreaming={showAgentWorking}
						/>
					</div>
				</DynamicUiFenceModeContext.Provider>
			);
		}
		return (
			<DynamicUiFenceModeContext.Provider value={dynamicUiFenceMode}>
				<div
					className={agentRootClass}
					data-turn-focus-fill-px={rootTurnFocusFillPxAttr}
					style={rootTurnFocusFillStyle}
				>
					<Markdown<IdeMarkdownBlock>
						bare
						blocks={buildIdeBlocks(outcome, false)}
						renderers={ideRenderers}
					/>
				</div>
			</DynamicUiFenceModeContext.Provider>
		);
	}

	if (renderUnits.length === 0) {
		if (content.trim()) {
			// info 协议原文防御：分段结果为空但内容是包络时，渲染可读文本而非 JSON 原文
			const envelopeText = readableTextFromRawEnvelope(content);
			if (envelopeText !== null) {
				return (
					<div
						className={agentRootClass}
						data-turn-focus-fill-px={rootTurnFocusFillPxAttr}
						style={rootTurnFocusFillStyle}
					>
						<TypewriterMd
							text={envelopeText || t('agent.emptyStructuredReply')}
							enabled={false}
							agentStreaming={showAgentWorking}
						/>
					</div>
				);
			}
			return (
				<DynamicUiFenceModeContext.Provider value={dynamicUiFenceMode}>
					<div
						className={agentRootClass}
						data-turn-focus-fill-px={rootTurnFocusFillPxAttr}
						style={rootTurnFocusFillStyle}
					>
						<TypewriterMd
							text={content}
							enabled={typewriter}
							agentStreaming={showAgentWorking}
						/>
					</div>
				</DynamicUiFenceModeContext.Provider>
			);
		}
		return (
			<div
				className={agentRootClass}
				data-turn-focus-fill-px={rootTurnFocusFillPxAttr}
				style={rootTurnFocusFillStyle}
			/>
		);
	}
	if (renderUnits.length === 1 && renderUnits[0]!.type === 'markdown') {
		// info 单 markdown 段：输出中可视化围栏渲染占位卡，回合结束才渲染完整组件
		return (
			<DynamicUiFenceModeContext.Provider value={dynamicUiFenceMode}>
				<div
					className={agentRootClass}
					data-turn-focus-fill-px={rootTurnFocusFillPxAttr}
					style={rootTurnFocusFillStyle}
				>
					<TypewriterMd
						text={renderUnits[0]!.text}
						enabled={typewriter}
						agentStreaming={showAgentWorking}
					/>
				</div>
			</DynamicUiFenceModeContext.Provider>
		);
	}

	return (
		<DynamicUiFenceModeContext.Provider value={dynamicUiFenceMode}>
			<div
				className={agentRootClass}
				data-turn-focus-fill-px={rootTurnFocusFillPxAttr}
				style={rootTurnFocusFillStyle}
			>
				<Markdown<IdeMarkdownBlock>
					bare
					blocks={buildIdeBlocks(renderUnits, false)}
					renderers={ideRenderers}
				/>
			</div>
		</DynamicUiFenceModeContext.Provider>
	);
});
/** 对外 Markdown 组件：为 fence/图片等官方扩展提供当前会话作用域。 */
export const ChatMarkdown = memo(function ChatMarkdown(props: Props) {
	const scope = useMemo(
		() => ({
			threadId: props.threadId ?? null,
			workspaceRoot: props.workspaceRoot ?? null,
			streaming: props.showAgentWorking === true,
		}),
		[props.threadId, props.workspaceRoot, props.showAgentWorking],
	);
	return (
		<ChatMarkdownPluginScopeContext.Provider value={scope}>
			<ChatMarkdownImpl {...props} />
		</ChatMarkdownPluginScopeContext.Provider>
	);
});
