import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import {
	parsePlanDocument,
	planBodyWithTodos,
	toPlanMd,
	generatePlanFilename,
	type PlanQuestion,
	type ParsedPlan,
} from '../../../../../agent-chat/src/utils/planParser';
import {
	extractLatestPlanDraftFromAssistantContent,
	extractLatestPlanDraftFromMessages,
	planDraftToMarkdown,
	planDraftToParsedPlan,
	planDraftToThreadPlan,
} from '../../../../../agent-chat/src/utils/planDraft';
import {
	flattenAssistantTextPartsForSearch,
	isStructuredAssistantMessage,
} from '../../../../../agent-chat/src/utils/agentStructuredMessage';
import { hashAgentAssistantContent } from '../../../../../agent-chat/src/utils/agentFileChangesPersist';
import { planExecutedKey } from '../utils/planExecutedKey';
import { extractLastTodosFromContent } from '../../../../../agent-chat/src/utils/agentChatSegments';
import { overlayPlanTodoStatuses, type ExecutionTodoItem } from '../../../../../agent-chat/src/utils/planTodoOverlay';
import { useLiveAssistantTodos, subscribeStreaming } from '../../../../../agent-chat/src/utils/streamingStore';
import * as streamingStoreModule from '../../../../../agent-chat/src/utils/streamingStore';

type Message = { role: string; content: string };

/**
 * 计划/Todo 相关性探测：仅当流式正文携带 plan_submit_draft、TodoWrite 或 '# Plan:' 标题时返回原文，
 * 否则返回恒定 ''，让依赖方在无关流式 token 期间保持稳定引用、不触发重渲染。
 */
export function planRelevantStreamGate(raw: string): string {
	if (!raw) {
		return '';
	}
	if (raw.includes('plan_submit_draft') || raw.includes('TodoWrite') || /^#\s+plan\s*:/im.test(raw)) {
		return raw;
	}
	return '';
}

/** 门控快照 getter：从已发布快照现算，无关帧恒返回 ''（React 按 Object.is bail out） */
function getPlanGatedStream(): string {
	return planRelevantStreamGate(streamingStoreModule.streamingStore.getStreaming());
}

/** 门控订阅：每次流式 flush 重新探测比对 */
function subscribePlanStream(listener: () => void): () => void {
	return subscribeStreaming(listener);
}

/** 门控流式 hook：App 级只感知计划/Todo 相关帧，无关 token 不再抬升整个工作区重渲染 */
export function usePlanStreaming(): string {
	return useSyncExternalStore(subscribePlanStream, getPlanGatedStream, getPlanGatedStream);
}

function extractPlanTitle(markdown: string): string | null {
	const match = markdown.match(/^#\s+Plan:\s*(.+)$/m);
	return match?.[1]?.trim() || null;
}

function extractMarkdownSection(markdown: string, heading: string): string {
	const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const regex = new RegExp(`^##\\s+${escaped}\\s*$`, 'm');
	const idx = markdown.search(regex);
	if (idx < 0) {
		return '';
	}
	const after = markdown.slice(idx).replace(regex, '').trim();
	const next = after.search(/^##\s+/m);
	return (next >= 0 ? after.slice(0, next) : after).trim();
}

function stripMarkdownSection(markdown: string, headingPattern: string): string {
	if (!markdown.trim()) {
		return '';
	}
	const regex = new RegExp(`^##\\s+(?:${headingPattern})\\s*$[\\s\\S]*?(?=^##\\s+|\\s*$)`, 'm');
	return markdown.replace(regex, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** 与下方 `^#\\s+Plan:` 行匹配一致（多行、大小写不敏感）。非结构化流式正文若无此行则不必跑 flatten。 */
export function streamingMayContainAgentPlanHeading(raw: string): boolean {
	if (!raw) {
		return false;
	}
	if (isStructuredAssistantMessage(raw)) {
		return true;
	}
	return /^#\s+plan\s*:/im.test(raw);
}

export function usePlanSystem(
	shell: NonNullable<Window['yunaShell']> | undefined,
	currentId: string | null,
	currentIdRef: RefObject<string | null>,
	messages: Message[],
	messagesThreadId: string | null,
	messagesRef: RefObject<Message[]>,
	workspace: string | null,
	defaultModel: string,
) {
	// 流式正文经计划/Todo 相关性门控订阅：无关 token 期间引用恒定，App 级不随每帧重渲染
	const streaming = usePlanStreaming();
	// 实时块派生的 Todo：签名缓存、仅 Todo 内容变化时更新引用，替代每帧解析流式正文
	const liveTodos = useLiveAssistantTodos();
	const [parsedPlan, setParsedPlan] = useState<ParsedPlan | null>(null);
	const [planFilePath, setPlanFilePath] = useState<string | null>(null);
	const [planFileRelPath, setPlanFileRelPath] = useState<string | null>(null);
	const [executedPlanKeys, setExecutedPlanKeys] = useState<string[]>([]);
	const [planQuestion, setPlanQuestion] = useState<PlanQuestion | null>(null);
	const [planQuestionRequestId, setPlanQuestionRequestId] = useState<string | null>(null);
	const planQuestionDismissedByThreadRef = useRef(new Map<string, string>());
	const [agentPlanBuildModelId, setAgentPlanBuildModelId] = useState('');
	const [editorPlanBuildModelId, setEditorPlanBuildModelId] = useState('');
	const [editorPlanReviewDismissed, setEditorPlanReviewDismissed] = useState(false);
	const [planTodoDraftOpen, setPlanTodoDraftOpen] = useState(false);
	const [planTodoDraftText, setPlanTodoDraftText] = useState('');
	const planTodoDraftInputRef = useRef<HTMLInputElement | null>(null);
	const planBuildPendingMarkerRef = useRef<{ threadId: string; pathKey: string } | null>(null);

	// ── Derived plan state ──
	const latestPersistedPlanDraft = useMemo(
		() => (currentId && messagesThreadId === currentId ? extractLatestPlanDraftFromMessages(messages) : null),
		[currentId, messagesThreadId, messages]
	);

	const latestPersistedAgentPlanMarkdown = useMemo(() => {
		if (latestPersistedPlanDraft) {
			return planDraftToMarkdown(latestPersistedPlanDraft);
		}
		if (!currentId || messagesThreadId !== currentId) {
			return '';
		}
		const msgs = messages;
		for (let i = msgs.length - 1; i >= 0; i--) {
			const m = msgs[i];
			if (m?.role !== 'assistant') continue;
			const flattened = flattenAssistantTextPartsForSearch(m.content);
			const heading = flattened.match(/^#\s+Plan:\s*.+$/m);
			if (heading && heading.index !== undefined) {
				return flattened.slice(heading.index).trim();
			}
		}
		return '';
	}, [currentId, messagesThreadId, messages, latestPersistedPlanDraft]);

	const streamingPlanDraft = useMemo(
		() => extractLatestPlanDraftFromAssistantContent(streaming),
		[streaming]
	);

	const agentPlanPreviewMarkdown = useMemo(() => {
		if (parsedPlan) return planBodyWithTodos(parsedPlan);
		if (streamingPlanDraft) {
			return planDraftToMarkdown(streamingPlanDraft);
		}
		if (!streamingMayContainAgentPlanHeading(streaming)) {
			return latestPersistedAgentPlanMarkdown;
		}
		const streamingText = flattenAssistantTextPartsForSearch(streaming);
		const heading = streamingText.match(/^#\s+Plan:\s*.+$/m);
		const streamingPreview = heading && heading.index !== undefined
			? streamingText.slice(heading.index).trim()
			: '';
		return streamingPreview || latestPersistedAgentPlanMarkdown;
	}, [parsedPlan, streaming, latestPersistedAgentPlanMarkdown, streamingPlanDraft]);

	const agentPlanEffectivePlan = useMemo(
		() =>
			parsedPlan ??
			(streamingPlanDraft
				? planDraftToParsedPlan(streamingPlanDraft)
				: latestPersistedPlanDraft
					? planDraftToParsedPlan(latestPersistedPlanDraft)
					: agentPlanPreviewMarkdown
						? parsePlanDocument(agentPlanPreviewMarkdown)
						: null),
		[parsedPlan, agentPlanPreviewMarkdown, streamingPlanDraft, latestPersistedPlanDraft]
	);

	const agentPlanPreviewTitle = useMemo(
		() => agentPlanEffectivePlan?.name ?? extractPlanTitle(agentPlanPreviewMarkdown),
		[agentPlanEffectivePlan, agentPlanPreviewMarkdown]
	);

	const agentPlanDocumentMarkdown = useMemo(() => {
		if (!agentPlanPreviewMarkdown) {
			return '';
		}
		const stripped = stripMarkdownSection(agentPlanPreviewMarkdown, 'To-dos|Todos|TODOs?');
		return stripped || agentPlanPreviewMarkdown;
	}, [agentPlanPreviewMarkdown]);

	const agentPlanGoalMarkdown = useMemo(() => {
		if (!agentPlanPreviewMarkdown) {
			return '';
		}
		return extractMarkdownSection(agentPlanPreviewMarkdown, 'Goal').trim();
	}, [agentPlanPreviewMarkdown]);

	const agentPlanTodosBase = useMemo(() => agentPlanEffectivePlan?.todos ?? [], [agentPlanEffectivePlan]);
	/**
	 * 最近一次执行态 TODO（TodoWrite）：实时块派生优先，其次门控后的流式正文（含 tool_call 标记），
	 * 回退到当前线程最后一条 assistant 消息；按 messagesThreadId 校验防串线程。
	 */
	const latestExecutionTodos = useMemo(() => {
		// 优先实时块派生 Todo：TodoWrite 完整 args 落盘即捕获，且仅内容变化才更新引用
		if (liveTodos.length > 0) {
			return liveTodos;
		}
		const fromStream = extractLastTodosFromContent(streaming);
		if (fromStream && fromStream.length > 0) {
			return fromStream;
		}
		if (!currentId || messagesThreadId !== currentId) {
			return null;
		}
		for (let i = messages.length - 1; i >= 0; i -= 1) {
			const m = messages[i];
			if (m?.role !== 'assistant' || typeof m.content !== 'string' || m.content.length === 0) {
				continue;
			}
			const todos = extractLastTodosFromContent(m.content);
			if (todos && todos.length > 0) {
				return todos;
			}
		}
		return null;
	}, [liveTodos, streaming, currentId, messagesThreadId, messages]);
	/** 计划态 todos 叠加执行态状态：计划文档仍是成员与顺序真相源，叠加只改状态 */
	const agentPlanTodos = useMemo(
		() => overlayPlanTodoStatuses(agentPlanTodosBase, latestExecutionTodos),
		[agentPlanTodosBase, latestExecutionTodos]
	);
	const agentPlanTodoDoneCount = useMemo(
		() => agentPlanTodos.filter((t) => t.status === 'completed').length,
		[agentPlanTodos]
	);
	const agentPlanGoalSummary = useMemo(() => {
		if (!agentPlanGoalMarkdown) {
			return '';
		}
		return agentPlanGoalMarkdown.split('\n')[0]?.trim() ?? '';
	}, [agentPlanGoalMarkdown]);

	const hasAgentPlanSidebarContent = Boolean(agentPlanPreviewMarkdown.trim());

	// ── Callbacks ──
	const getLatestAgentPlan = useCallback((): ParsedPlan | null => {
		if (parsedPlan) return parsedPlan;
		const draftFromStreaming = extractLatestPlanDraftFromAssistantContent(streaming);
		if (draftFromStreaming) {
			return planDraftToParsedPlan(draftFromStreaming);
		}
		if (streamingMayContainAgentPlanHeading(streaming)) {
			const streamingText = flattenAssistantTextPartsForSearch(streaming);
			const heading = streamingText.match(/^#\s+Plan:\s*.+$/m);
			if (heading && heading.index !== undefined) {
				return parsePlanDocument(streamingText.slice(heading.index).trim());
			}
		}
		const draftFromMessages = extractLatestPlanDraftFromMessages(messagesRef.current);
		if (draftFromMessages) {
			return planDraftToParsedPlan(draftFromMessages);
		}
		const msgs = messagesRef.current;
		for (let i = msgs.length - 1; i >= 0; i--) {
			const m = msgs[i];
			if (m?.role !== 'assistant') continue;
			const flat = flattenAssistantTextPartsForSearch(m.content);
			const h = flat.match(/^#\s+Plan:\s*.+$/m);
			if (h && h.index !== undefined) {
				return parsePlanDocument(flat.slice(h.index).trim());
			}
		}
		return null;
	}, [parsedPlan, streaming, messagesRef]);

	const planToStructuredDraft = useCallback(
		(plan: ParsedPlan) =>
			planDraftToThreadPlan(
				{
					title: plan.name,
					goal: plan.overview,
					scopeContext: [],
					executionOverview: [],
					implementationSteps: plan.todos.map((todo) => ({
						title: todo.content.split(':')[0]?.trim() ?? todo.content,
						description: todo.content,
					})),
					todos: plan.todos.map((todo) => ({
						id: todo.id,
						content: todo.content,
						status: todo.status,
					})),
					filesToChange: [],
					risksAndEdgeCases: [],
					openQuestions: [],
				},
				{ path: planFilePath, relPath: planFileRelPath }
			),
		[planFilePath, planFileRelPath]
	);

	const persistPlanDraft = useCallback(
		async (plan: ParsedPlan) => {
			if (!shell) return;
			try {
				const content = toPlanMd(plan);
				if (planFileRelPath || planFilePath) {
					await shell.invoke('fs:writeFile', planFileRelPath ?? planFilePath ?? '', content);
				} else {
					const filename = generatePlanFilename(plan.name);
					const r = (await shell.invoke('plan:save', { filename, content, workspaceRoot: workspace ?? '' })) as
						| { ok: true; path: string; relPath?: string }
						| { ok: false; error?: string };
					if (r.ok) {
						setPlanFilePath(r.path);
						setPlanFileRelPath(r.relPath ?? null);
					}
				}
				const threadId = currentIdRef.current;
				if (threadId) {
					await shell.invoke('plan:saveStructured', {
						threadId,
						plan: planToStructuredDraft(plan),
					});
				}
			} catch (error) {
				console.error('[plan:draftPersist]', error);
			}
		},
		[shell, planFileRelPath, planFilePath, planToStructuredDraft, currentIdRef, workspace]
	);

	const updatePlanDraft = useCallback(
		(mutator: (plan: ParsedPlan) => ParsedPlan | null) => {
			const basePlan = getLatestAgentPlan();
			if (!basePlan) return null;
			const nextPlan = mutator(basePlan);
			if (!nextPlan) return null;
			setParsedPlan(nextPlan);
			void persistPlanDraft(nextPlan);
			return nextPlan;
		},
		[getLatestAgentPlan, persistPlanDraft]
	);

	const onPlanTodoToggle = useCallback(
		(id: string) => {
			updatePlanDraft((basePlan) => ({
				...basePlan,
				todos: basePlan.todos.map((t) =>
					t.id === id
						? { ...t, status: t.status === 'completed' ? ('pending' as const) : ('completed' as const) }
						: t
				),
			}));
		},
		[updatePlanDraft]
	);

	/**
	 * 回合结束回写：把执行态 TodoWrite 状态叠加进计划态并持久化（plan md + 结构化快照）。
	 * 流式期间的实时呈现由 agentPlanTodos 叠加派生；此回写保证落盘与快照不再停留在制定时状态。
	 */
	const reconcilePlanFromExecutionTodos = useCallback(
		(execTodos: readonly ExecutionTodoItem[] | null) => {
			if (!execTodos || execTodos.length === 0) {
				return;
			}
			const base = getLatestAgentPlan();
			if (!base) {
				return;
			}
			const merged: ParsedPlan = { ...base, todos: overlayPlanTodoStatuses(base.todos, execTodos) };
			setParsedPlan(merged);
			void persistPlanDraft(merged);
		},
		[getLatestAgentPlan, persistPlanDraft]
	);

	const onPlanAddTodo = useCallback(() => {
		if (!getLatestAgentPlan()) return;
		setPlanTodoDraftOpen(true);
		setPlanTodoDraftText('');
	}, [getLatestAgentPlan]);

	const onPlanAddTodoCancel = useCallback(() => {
		setPlanTodoDraftOpen(false);
		setPlanTodoDraftText('');
	}, []);

	const onPlanAddTodoSubmit = useCallback(() => {
		const nextText = planTodoDraftText.trim();
		if (!nextText) return;
		updatePlanDraft((currentPlan) => ({
			...currentPlan,
			todos: [
				...currentPlan.todos,
				{
					id: `todo-${currentPlan.todos.length + 1}`,
					content: nextText,
					status: 'pending',
				},
			],
		}));
		setPlanTodoDraftOpen(false);
		setPlanTodoDraftText('');
	}, [planTodoDraftText, updatePlanDraft]);

	const onPlanQuestionSkip = useCallback(() => {
		const id = currentIdRef.current;
		const msgs = messagesRef.current;
		const last = [...msgs].reverse().find((m) => m.role === 'assistant');
		if (id && last) {
			planQuestionDismissedByThreadRef.current.set(id, hashAgentAssistantContent(last.content));
		}
	}, [currentIdRef, messagesRef]);

	const planReviewPathKeyMemo = useMemo(
		() => planExecutedKey(workspace, planFileRelPath, planFilePath),
		[workspace, planFileRelPath, planFilePath]
	);

	const planReviewIsBuilt = useMemo(
		() => Boolean(planReviewPathKeyMemo && executedPlanKeys.includes(planReviewPathKeyMemo)),
		[planReviewPathKeyMemo, executedPlanKeys]
	);

	// ── Effects ──
	useEffect(() => {
		if (!shell || !currentId) {
			setExecutedPlanKeys([]);
			return;
		}
		let cancelled = false;
		void shell.invoke('threads:getExecutedPlanKeys', currentId).then((r) => {
			if (cancelled) return;
			const rec = r as { ok?: boolean; keys?: string[] };
			setExecutedPlanKeys(rec.ok && Array.isArray(rec.keys) ? rec.keys : []);
		});
		return () => { cancelled = true; };
	}, [shell, currentId]);

	useEffect(() => {
		if (!shell || !currentId) {
			setPlanFilePath(null);
			setPlanFileRelPath(null);
			return;
		}
		let cancelled = false;
		void shell.invoke('threads:getPlan', currentId).then((response) => {
			if (cancelled) {
				return;
			}
			const result = response as {
				ok?: boolean;
				plan?: { sourcePath?: string | null; sourceRelPath?: string | null } | null;
			};
			setPlanFilePath(result.ok ? result.plan?.sourcePath ?? null : null);
			setPlanFileRelPath(result.ok ? result.plan?.sourceRelPath ?? null : null);
		});
		return () => {
			cancelled = true;
		};
	}, [shell, currentId]);

	useEffect(() => {
		if (!defaultModel.trim()) return;
		setAgentPlanBuildModelId((prev) => (prev.trim() ? prev : defaultModel));
	}, [defaultModel, parsedPlan, agentPlanPreviewMarkdown]);

	useEffect(() => {
		if (!agentPlanEffectivePlan) {
			setPlanTodoDraftOpen(false);
			setPlanTodoDraftText('');
		}
	}, [agentPlanEffectivePlan]);

	useEffect(() => {
		if (!planTodoDraftOpen) return;
		const id = window.requestAnimationFrame(() => {
			planTodoDraftInputRef.current?.focus();
			planTodoDraftInputRef.current?.select();
		});
		return () => window.cancelAnimationFrame(id);
	}, [planTodoDraftOpen]);

	const resetPlanState = useCallback(() => {
		setParsedPlan(null);
		setPlanFilePath(null);
		setPlanFileRelPath(null);
		setExecutedPlanKeys([]);
		setPlanQuestion(null);
		setPlanQuestionRequestId(null);
		planBuildPendingMarkerRef.current = null;
	}, []);

	return {
		// State
		parsedPlan, setParsedPlan,
		planFilePath, setPlanFilePath,
		planFileRelPath, setPlanFileRelPath,
		executedPlanKeys, setExecutedPlanKeys,
		planQuestion, setPlanQuestion,
		planQuestionRequestId, setPlanQuestionRequestId,
		planQuestionDismissedByThreadRef,
		agentPlanBuildModelId, setAgentPlanBuildModelId,
		editorPlanBuildModelId, setEditorPlanBuildModelId,
		editorPlanReviewDismissed, setEditorPlanReviewDismissed,
		planTodoDraftOpen, setPlanTodoDraftOpen,
		planTodoDraftText, setPlanTodoDraftText,
		planTodoDraftInputRef,
		planBuildPendingMarkerRef,
		// Derived
		latestPersistedAgentPlanMarkdown,
		agentPlanPreviewMarkdown,
		agentPlanEffectivePlan,
		agentPlanPreviewTitle,
		agentPlanDocumentMarkdown,
		agentPlanGoalMarkdown,
		agentPlanTodos,
		agentPlanTodoDoneCount,
		agentPlanGoalSummary,
		hasAgentPlanSidebarContent,
		planReviewPathKeyMemo,
		planReviewIsBuilt,
		// Callbacks
		getLatestAgentPlan,
		planToStructuredDraft,
		persistPlanDraft,
		updatePlanDraft,
		onPlanTodoToggle,
		reconcilePlanFromExecutionTodos,
		onPlanAddTodo,
		onPlanAddTodoCancel,
		onPlanAddTodoSubmit,
		onPlanQuestionSkip,
		resetPlanState,
	};
}
