// 共享聊天正文渲染内核：react-markdown + remark-gfm，提供可注入的块渲染注册表与围栏代码渲染器
import {
	Children,
	Fragment,
	isValidElement,
	useState,
	type ComponentProps,
	type ReactElement,
	type ReactNode,
} from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type {
	ChatUiAssistantPart,
	ChatUiCodeFenceRenderer,
	ChatUiMarkdownBlock,
	ChatUiMarkdownBlockBase,
	ChatUiMarkdownBlockKind,
	ChatUiMarkdownBlockRenderer,
	ChatUiMarkdownComponents,
	ChatUiMarkdownRenderContext,
	ChatUiMarkdownRenderers,
	ChatUiThinkingPart,
	ChatUiToolGroupPart,
	ChatUiToolStep,
} from './types';

/** 正文渲染属性 */
export interface MarkdownProps<TBlock extends ChatUiMarkdownBlockBase = ChatUiMarkdownBlock> {
	/** markdown 正文（未传 blocks / parseBlocks / parts 时生效） */
	content?: string;
	/** 追加到根节点的类名 */
	className?: string;
	/** 结构化内容块（传入时按块渲染，忽略 content） */
	parts?: ChatUiAssistantPart[];
	/** 宿主预解析的块列表（优先于 parseBlocks / parts / content） */
	blocks?: TBlock[];
	/** 宿主解析入口：接收正文与结构化块，返回宿主块列表 */
	parseBlocks?: (content: string, parts?: ChatUiAssistantPart[]) => TBlock[];
	/** 块渲染注册表（未注入的块类型走共享默认） */
	renderers?: ChatUiMarkdownRenderers<TBlock>;
	/** markdown 元素映射覆盖项（链接、表格等） */
	markdownComponents?: ChatUiMarkdownComponents;
	/** 是否省略根节点包裹（宿主已有背景容器时使用） */
	bare?: boolean;
	/** 思考块自定义渲染器（parts 模式向后兼容） */
	renderThinking?: (part: ChatUiThinkingPart) => ReactNode;
	/** 工具分组自定义渲染器（parts 模式向后兼容） */
	renderToolCard?: (group: ChatUiToolGroupPart) => ReactNode;
}

/** markdown 元素默认映射：补外链属性、表格横向滚动容器与只读任务框 */
const DEFAULT_MARKDOWN_COMPONENTS: Components = {
	// 链接统一新窗口打开并阻断来源携带
	a: ({ node: _node, ...props }) => (
		<a {...props} target="_blank" rel="noreferrer noopener" />
	),
	// 表格包裹横向滚动容器，避免窄容器内溢出
	table: ({ node: _node, ...props }) => (
		<div className="ref-md-table-scroll">
			<table {...props} />
		</div>
	),
	// 任务列表复选框保持只读展示
	input: ({ node: _node, ...props }) => (
		<input {...props} className="ref-md-task-checkbox" disabled />
	),
};

/** pre 元素属性（node 由 react-markdown 注入，不透传） */
type PreElementProps = ComponentProps<'pre'> & { node?: unknown };

/** 围栏 code 元素形状 */
type CodeElement = ReactElement<{ className?: string; children?: ReactNode }>;

/**
 * 判定节点是否为围栏 code 元素。
 * @param node 待判定节点
 * @returns 命中时收窄为 code 元素
 */
function isCodeElement(node: ReactNode): node is CodeElement {
	return isValidElement(node);
}

/**
 * 提取围栏代码块纯文本。
 * @param children code 元素子节点
 * @returns 拼接后的代码文本
 */
function flattenCodeText(children: ReactNode): string {
	if (typeof children === 'string') return children;
	if (Array.isArray(children)) {
		return children.map((child) => (typeof child === 'string' ? child : '')).join('');
	}
	return '';
}

/**
 * 从围栏 className（language-xxx）提取语言名。
 * @param className code 元素类名
 * @returns 语言名，未命中返回空串
 */
function extractFenceLanguage(className?: string): string {
	if (!className) return '';
	const match = /(?:^|\s)language-([\w+#.-]+)/.exec(className);
	return match?.[1] ?? '';
}

/**
 * 构建 pre 渲染器：解析围栏语言与代码文本后交给宿主 codeFence 渲染器，
 * 未注入时保持默认 pre 输出。
 * @param codeFence 宿主围栏渲染器
 * @returns pre 元素渲染函数
 */
function createPreRenderer(codeFence?: ChatUiCodeFenceRenderer): NonNullable<Components['pre']> {
	/** 围栏 pre 渲染组件 */
	function MarkdownPre({ children, node: _node, ...rest }: PreElementProps): ReactNode {
		// code 子元素：围栏代码块固定为单个 code
		const codeEl = Children.toArray(children).find(isCodeElement);
		// 内层 code 类名
		const codeClassName = codeEl?.props.className;
		// 围栏语言与代码文本
		const language = extractFenceLanguage(codeClassName);
		const code = codeEl ? flattenCodeText(codeEl.props.children) : '';
		if (!codeFence) {
			// 动态组件围栏：无宿主渲染器时以安全预览卡展示源码
			if (language === 'dynamic-ui') {
				return (
					<div className="ref-widget-block" data-lang="dynamic-ui">
						<div className="ref-widget-note">动态组件 · 预览</div>
						<pre className="ref-widget-source">{code}</pre>
					</div>
				);
			}
			return (
				<div className="ref-code-block">
					{codeEl ? (
						<button
							type="button"
							className="ref-code-copy"
							title="复制代码"
							aria-label="复制代码"
							onClick={() => {
								if (typeof navigator !== 'undefined' && navigator.clipboard) {
									void navigator.clipboard.writeText(code);
								}
							}}
						>
							复制
						</button>
					) : null}
					<pre {...rest}>{children}</pre>
				</div>
			);
		}
		return codeFence({
			language,
			code,
			...(codeClassName ? { codeClassName } : {}),
			preProps: rest,
		});
	}
	return MarkdownPre;
}

/**
 * 合并默认元素映射与宿主覆盖项，围栏 pre 统一走 codeFence 分发。
 * @param overrides 宿主元素覆盖项
 * @param codeFence 宿主围栏渲染器
 * @returns react-markdown 元素映射
 */
function buildMarkdownComponents(
	overrides: ChatUiMarkdownComponents | undefined,
	codeFence: ChatUiCodeFenceRenderer | undefined,
): Components {
	return {
		...DEFAULT_MARKDOWN_COMPONENTS,
		...(overrides ?? {}),
		pre: createPreRenderer(codeFence),
	};
}

/** react-markdown 插件数组：模块级复用，避免每次渲染新建数组导致内部记忆失效 */
const REMARK_PLUGINS = [remarkGfm];

/** 元素映射缓存：按「覆盖项引用 + 围栏渲染器」复用；未注入覆盖项时单独复用默认单例 */
const markdownComponentsCache = new WeakMap<ChatUiMarkdownComponents, Map<ChatUiCodeFenceRenderer | undefined, Components>>();
/** 无覆盖项时的默认元素映射：按围栏渲染器缓存 */
const defaultMarkdownComponentsCache = new Map<ChatUiCodeFenceRenderer | undefined, Components>();

/**
 * 构造并缓存元素映射：相同覆盖项与围栏渲染器只创建一次。
 * @param overrides 宿主元素覆盖项
 * @param codeFence 宿主围栏渲染器
 * @returns react-markdown 元素映射
 */
function resolveMarkdownComponents(
	overrides: ChatUiMarkdownComponents | undefined,
	codeFence: ChatUiCodeFenceRenderer | undefined,
): Components {
	if (!overrides) {
		const cachedDefault = defaultMarkdownComponentsCache.get(codeFence);
		if (cachedDefault) {
			return cachedDefault;
		}
		const builtDefault = buildMarkdownComponents(undefined, codeFence);
		defaultMarkdownComponentsCache.set(codeFence, builtDefault);
		return builtDefault;
	}
	let byFence = markdownComponentsCache.get(overrides);
	if (!byFence) {
		byFence = new Map();
		markdownComponentsCache.set(overrides, byFence);
	}
	const cached = byFence.get(codeFence);
	if (cached) {
		return cached;
	}
	const built = buildMarkdownComponents(overrides, codeFence);
	byFence.set(codeFence, built);
	return built;
}

/**
 * 渲染一段 markdown 文本（段落 / 列表 / 表格 / 引用 / 链接 / 行内码 / 围栏代码）。
 * @param text markdown 正文
 * @param overrides 元素覆盖项
 * @param codeFence 围栏渲染器
 * @returns 渲染节点
 */
function renderMarkdownText(
	text: string,
	overrides: ChatUiMarkdownComponents | undefined,
	codeFence: ChatUiCodeFenceRenderer | undefined,
): ReactNode {
	return (
		<ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={resolveMarkdownComponents(overrides, codeFence)}>
			{text}
		</ReactMarkdown>
	);
}

/** 默认渲染上下文：在基础上下文上补充共享元素映射与围栏渲染器 */
interface DefaultRenderContext extends ChatUiMarkdownRenderContext {
	/** 元素覆盖项 */
	markdownComponents?: ChatUiMarkdownComponents;
	/** 围栏渲染器 */
	codeFence?: ChatUiCodeFenceRenderer;
}

/** 默认块渲染器 */
type DefaultBlockRenderer = (block: ChatUiMarkdownBlock, context: DefaultRenderContext) => ReactNode;

/**
 * 把未知载荷读取为对象记录。
 * @param value 待读取值
 * @returns 对象记录或 null
 */
function asRecord(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/**
 * 从对象记录读取字符串字段。
 * @param record 对象记录
 * @param key 字段名
 * @returns 字符串值或 undefined
 */
function readString(record: Record<string, unknown> | null, key: string): string | undefined {
	const value = record?.[key];
	return typeof value === 'string' ? value : undefined;
}

/**
 * 从对象记录读取布尔字段。
 * @param record 对象记录
 * @param key 字段名
 * @returns 布尔值或 undefined
 */
function readBoolean(record: Record<string, unknown> | null, key: string): boolean | undefined {
	const value = record?.[key];
	return typeof value === 'boolean' ? value : undefined;
}

/** 默认思考折叠块：宿主未注入 thinking 渲染器时的兜底 */
function DefaultThinkingBlock({ content, label, defaultCollapsed }: {
	/** 思考正文 */
	content: string;
	/** 折叠标题 */
	label?: string;
	/** 是否默认折叠 */
	defaultCollapsed?: boolean;
}): ReactNode {
	// 折叠状态：默认展开，受 defaultCollapsed 控制
	const [open, setOpen] = useState(!defaultCollapsed);
	return (
		<div className="ref-thought-block" data-state={open ? 'expanded' : 'collapsed'}>
			<button
				type="button"
				className="ref-thought-head"
				aria-expanded={open}
				onClick={() => setOpen((value) => !value)}
			>
				<span className="ref-thought-head-indicator" aria-hidden />
				<span className="ref-thought-head-label">{label ?? '思考过程'}</span>
			</button>
			{open ? <div className="ref-thought-panel">{content}</div> : null}
		</div>
	);
}

/**
 * 读取工具步骤列表。
 * @param value 载荷
 * @returns 工具步骤数组
 */
function readToolSteps(value: unknown): ChatUiToolStep[] {
	if (!Array.isArray(value)) return [];
	return value.filter((item): item is ChatUiToolStep => {
		const record = asRecord(item);
		return record !== null && typeof record.id === 'string' && typeof record.title === 'string';
	});
}

/** 默认工具卡：宿主未注入 toolCard 渲染器时的兜底 */
function DefaultToolCard({ steps, label }: { steps: ChatUiToolStep[]; label?: string }): ReactNode {
	return (
		<div className="ref-tool-group">
			<div className="ref-tool-group-head">
				<span className="ref-tool-group-title">{label ?? `${steps.length} 步`}</span>
			</div>
			<ul className="ref-tool-group-steps">
				{steps.map((step) => (
					<li key={step.id} className={`ref-tool-group-step is-${step.status}`}>
						<span className="ref-tool-group-dot" aria-hidden />
						<span className="ref-tool-group-step-title">{step.title}</span>
						<span className="ref-tool-group-step-status">{step.statusLabel ?? step.status}</span>
					</li>
				))}
			</ul>
		</div>
	);
}

/** 共享默认块渲染器：只在宿主未注入对应键时生效 */
const DEFAULT_BLOCK_RENDERERS: Partial<Record<ChatUiMarkdownBlockKind, DefaultBlockRenderer>> = {
	// 正文块：交给 react-markdown
	markdown: (block, context) => {
		const record = asRecord(block.data);
		return renderMarkdownText(readString(record, 'content') ?? '', context.markdownComponents, context.codeFence);
	},
	// 思考块：默认折叠展示
	thinking: (block) => {
		const record = asRecord(block.data);
		return (
			<DefaultThinkingBlock
				content={readString(record, 'content') ?? ''}
				label={readString(record, 'label')}
				defaultCollapsed={readBoolean(record, 'defaultCollapsed')}
			/>
		);
	},
	// 工具卡：默认步骤列表
	toolCard: (block) => {
		const record = asRecord(block.data);
		return <DefaultToolCard steps={readToolSteps(record?.steps)} label={readString(record, 'label')} />;
	},
};

/**
 * 渲染单个块：优先宿主注册表，其次共享默认，未命中返回 null。
 * @param block 内容块
 * @param index 块索引
 * @param content 原始正文
 * @param renderers 注册表
 * @param codeFence 围栏渲染器
 * @param markdownComponents 宿主元素覆盖项
 * @returns 渲染节点
 */
function renderBlock<TBlock extends ChatUiMarkdownBlockBase>(
	block: TBlock,
	index: number,
	content: string,
	renderers: ChatUiMarkdownRenderers<TBlock> | undefined,
	codeFence: ChatUiCodeFenceRenderer | undefined,
	markdownComponents: ChatUiMarkdownComponents | undefined,
): ReactNode {
	// 块唯一键
	const key = block.id ?? `md-block-${index}`;
	// 渲染上下文
	const context: ChatUiMarkdownRenderContext = { index, content };
	// 宿主注入的渲染器
	const injected = renderers?.[block.kind] as ChatUiMarkdownBlockRenderer<TBlock> | undefined;
	if (injected) {
		return <Fragment key={key}>{injected(block, context)}</Fragment>;
	}
	// 共享默认渲染器
	const fallback = DEFAULT_BLOCK_RENDERERS[block.kind];
	if (fallback) {
		return (
			<Fragment key={key}>
				{fallback(block as ChatUiMarkdownBlock, { ...context, markdownComponents, codeFence })}
			</Fragment>
		);
	}
	return null;
}

/**
 * parts 模式单块渲染（向后兼容）：文本走 markdown，思考与工具块仅在有注入时渲染。
 * @param part 内容块
 * @param index 索引
 * @param renderThinking 思考渲染器
 * @param renderToolCard 工具卡渲染器
 * @param codeFence 围栏渲染器
 * @param markdownComponents 元素覆盖项
 * @returns 渲染节点
 */
function renderPart(
	part: ChatUiAssistantPart,
	index: number,
	renderThinking: ((part: ChatUiThinkingPart) => ReactNode) | undefined,
	renderToolCard: ((group: ChatUiToolGroupPart) => ReactNode) | undefined,
	codeFence: ChatUiCodeFenceRenderer | undefined,
	markdownComponents: ChatUiMarkdownComponents | undefined,
): ReactNode {
	// 文本块：交给 markdown 渲染器
	if (part.kind === 'text') {
		return (
			<Fragment key={part.id ?? `md-text-${index}`}>
				{renderMarkdownText(part.content, markdownComponents, codeFence)}
			</Fragment>
		);
	}
	// 思考块：未注入渲染器时跳过
	if (part.kind === 'thinking') {
		if (!renderThinking) {
			return null;
		}
		return <Fragment key={part.id ?? `md-thinking-${index}`}>{renderThinking(part)}</Fragment>;
	}
	// 工具分组：未注入渲染器时跳过
	if (!renderToolCard) {
		return null;
	}
	return <Fragment key={part.id ?? `md-tool-${index}`}>{renderToolCard(part)}</Fragment>;
}

/** 正文渲染组件：纯展示，不持有任何宿主状态 */
export function Markdown<TBlock extends ChatUiMarkdownBlockBase = ChatUiMarkdownBlock>({
	content = '',
	className,
	parts,
	blocks,
	parseBlocks,
	renderers,
	markdownComponents,
	bare = false,
	renderThinking,
	renderToolCard,
}: MarkdownProps<TBlock>) {
	// 根节点类名：保留共享 markdown 语义类，附加宿主类名
	const rootClass = `ref-md-root yuna-chat-markdown${className ? ` ${className}` : ''}`;
	// 围栏渲染器：来自注册表
	const codeFence = renderers?.codeFence;
	// 宿主预解析块：显式 blocks 优先，其次 parseBlocks
	const resolvedBlocks: TBlock[] | null =
		blocks && blocks.length > 0
			? blocks
			: parseBlocks
				? parseBlocks(content, parts)
				: null;
	// 渲染主体：块模式 → parts 模式 → 单段正文
	let body: ReactNode;
	if (resolvedBlocks && resolvedBlocks.length > 0) {
		body = resolvedBlocks.map((block, index) =>
			renderBlock(block, index, content, renderers, codeFence, markdownComponents),
		);
	} else if (Array.isArray(parts) && parts.length > 0) {
		body = parts.map((part, index) =>
			renderPart(part, index, renderThinking, renderToolCard, codeFence, markdownComponents),
		);
	} else {
		body = renderMarkdownText(content, markdownComponents, codeFence);
	}
	// 宿主已有根容器时省略共享包裹
	if (bare) {
		return <>{body}</>;
	}
	return <div className={rootClass}>{body}</div>;
}
