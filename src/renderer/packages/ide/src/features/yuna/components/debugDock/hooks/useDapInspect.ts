// info Dock 检查控制：会话 → 栈帧 → 作用域 → 变量树（懒加载子节点）
// info 会话/帧变化时自动重拉；全部请求失败静默收敛为空集合，不阻断面板

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDapScopes, useDapStack, useDapVariables } from '../../../../../../../agent-chat/src/apis/dap';
import type { DapScope, DapStackFrame, DapVariableNode, DapVariableTree } from '../../../../../../../agent-chat/src/apis/dap';
import type { IdeDapSessionSnapshot } from '../../../../../../../agent-chat/src/types/ipcTypes';

/** 检查控制器返回值 */
export interface DapInspectController {
	/** 栈帧列表 */
	frames: DapStackFrame[];
	/** 当前选中帧 id */
	frameId: number | null;
	/** 选择帧 */
	selectFrame: (frameId: number) => void;
	/** 作用域列表 */
	scopes: DapScope[];
	/** 合并懒加载子节点后的变量树 */
	tree: DapVariableTree | null;
	/** 栈帧加载中 */
	stackLoading: boolean;
	/** 作用域/变量加载中 */
	inspectLoading: boolean;
	/** 正在展开的变量引用 */
	expandingReference: number | null;
	/** 展开变量子节点 */
	expandVariable: (reference: number) => void;
}

/** 缓存中无子节点的空集合（引用稳定） */
const EMPTY_CHILDREN: Record<number, DapVariableNode[]> = {};

/**
 * 检查控制器。
 * @param threadId 当前聊天线程 id
 * @param session 当前生效会话
 */
export function useDapInspect(threadId: string, session: IdeDapSessionSnapshot | null): DapInspectController {
	const [, fetchStack] = useDapStack();
	const [, fetchScopes] = useDapScopes();
	const [, fetchVariables] = useDapVariables();

	// info 以 ref 镜像最新 fetch，避免 effect 依赖 useCallback
	const stackRef = useRef(fetchStack);
	const scopesRef = useRef(fetchScopes);
	const variablesRef = useRef(fetchVariables);
	stackRef.current = fetchStack;
	scopesRef.current = fetchScopes;
	variablesRef.current = fetchVariables;

	// info 栈帧/作用域/变量树与加载态
	const [frames, setFrames] = useState<DapStackFrame[]>([]);
	const [frameId, setFrameId] = useState<number | null>(null);
	const [scopes, setScopes] = useState<DapScope[]>([]);
	const [tree, setTree] = useState<DapVariableTree | null>(null);
	const [stackLoading, setStackLoading] = useState(false);
	const [inspectLoading, setInspectLoading] = useState(false);
	const [expandingReference, setExpandingReference] = useState<number | null>(null);
	const [childrenByReference, setChildrenByReference] = useState<Record<number, DapVariableNode[]>>(EMPTY_CHILDREN);

	// info 会话标识（id/线程号/状态）变化时重拉栈帧
	const sessionId = session?.id ?? '';
	const dapThreadId = session?.dapThreadId;
	const sessionState = session?.state ?? '';

	useEffect(() => {
		if (!sessionId) {
			setFrames([]);
			setFrameId(null);
			setScopes([]);
			setTree(null);
			setChildrenByReference(EMPTY_CHILDREN);
			return;
		}
		let cancelled = false;
		setStackLoading(true);
		stackRef
			.current({ data: { threadId, sessionId, ...(dapThreadId !== undefined ? { dapThreadId } : {}) } })
			.then((res) => {
				if (cancelled) return;
				const nextFrames = res.data?.ok ? res.data.stackFrames ?? [] : [];
				setFrames(nextFrames);
				setFrameId((prev) => {
					if (prev !== null && nextFrames.some((frame) => frame.id === prev)) return prev;
					return nextFrames[0]?.id ?? null;
				});
			})
			.catch(() => {
				if (!cancelled) setFrames([]);
			})
			.finally(() => {
				if (!cancelled) setStackLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [threadId, sessionId, dapThreadId, sessionState]);

	// info 帧变化时重拉作用域与变量树
	useEffect(() => {
		if (!sessionId || frameId === null) {
			setScopes([]);
			setTree(null);
			return;
		}
		let cancelled = false;
		setInspectLoading(true);
		setChildrenByReference(EMPTY_CHILDREN);
		scopesRef
			.current({ data: { threadId, sessionId, frameId } })
			.then((res) => {
				if (!cancelled) setScopes(res.data?.ok ? res.data.scopes ?? [] : []);
			})
			.catch(() => {
				if (!cancelled) setScopes([]);
			});
		variablesRef
			.current({ data: { threadId, sessionId, frameId, maxDepth: 3 } })
			.then((res) => {
				if (!cancelled) setTree(res.data?.ok ? res.data.tree ?? null : null);
			})
			.catch(() => {
				if (!cancelled) setTree(null);
			})
			.finally(() => {
				if (!cancelled) setInspectLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [threadId, sessionId, frameId]);

	// info 选择帧
	const selectFrame = useCallback((nextFrameId: number) => {
		setFrameId(nextFrameId);
	}, []);

	// info 懒加载变量子节点并写入缓存
	const expandVariable = useCallback(
		(reference: number) => {
			if (!sessionId) return;
			setExpandingReference(reference);
			variablesRef
				.current({ data: { threadId, sessionId, variablesReference: reference } })
				.then((res) => {
					const children = res.data?.ok ? res.data.variables ?? [] : [];
					setChildrenByReference((prev) => ({ ...prev, [reference]: children }));
				})
				.catch(() => undefined)
				.finally(() => setExpandingReference(null));
		},
		[threadId, sessionId],
	);

	// info 递归合并懒加载子节点到变量树
	const mergedTree = useMemo(() => {
		if (!tree) return null;
		const attach = (nodes: DapVariableNode[]): DapVariableNode[] =>
			nodes.map((node) => {
				const children = childrenByReference[node.variablesReference] ?? node.children;
				return children ? { ...node, children: attach(children) } : node;
			});
		return { ...tree, nodes: attach(tree.nodes) };
	}, [tree, childrenByReference]);

	return {
		frames,
		frameId,
		selectFrame,
		scopes,
		tree: mergedTree,
		stackLoading,
		inspectLoading,
		expandingReference,
		expandVariable,
	};
}
