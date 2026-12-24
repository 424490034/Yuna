/**
 * useBreakpointGutter — 单个编辑器实例的 gutter 断点交互与装饰。
 * 每个分组各自挂载 EditorPane，因此点击订阅与装饰天然按实例隔离；
 * 断点数据经 apis/dap 的 useDapBreakpoints 读写，调试状态事件到达后重新拉取本文件断点。
 */

import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import type { editor as MonacoEditorNS } from 'monaco-editor';
import { useDapBreakpoints } from '../../../../../agent-chat/src/apis/dap';
import { subscribeDebugState } from '../../../../../agent-chat/src/utils/debugStateStore';
import type { YunaFolder } from '../../../../../agent-chat/src/utils/workspaceFolders';
import {
	breakpointGlyphClassName,
	buildBreakpointBody,
	isRpcOk,
	readBreakpointList,
	readYunaWinId,
	resolveBreakpointAbsolutePath,
	toggleBreakpointLine,
	type BreakpointMark,
	type BreakpointOp,
} from './breakpointGutterLogic';

/** Monaco 鼠标目标：glyph 边距栏（= MouseTargetType.GUTTER_GLYPH_MARGIN） */
const TARGET_GUTTER_GLYPH_MARGIN = 2;
/** Monaco 鼠标目标：行号栏（= MouseTargetType.GUTTER_LINE_NUMBERS） */
const TARGET_GUTTER_LINE_NUMBERS = 3;

/** useBreakpointGutter 入参 */
export interface UseBreakpointGutterParams {
	/** 本实例编辑器引用 */
	editorRef: MutableRefObject<MonacoEditorNS.IStandaloneCodeEditor | null>;
	/** 实例挂载序号（更换实例后重建点击订阅并重拉断点） */
	mountedTick: number;
	/** 当前编辑器文件路径 */
	filePath: string;
	/** 当前 tab 归属根键 */
	tabRootKey?: string;
	/** 窗口已挂载 folder 列表 */
	folders?: YunaFolder[];
	/** 主根绝对路径 */
	mainRootAbs?: string | null;
	/** 当前会话线程 id（断点 RPC 作用域） */
	threadId: string | null;
	/** 是否允许断点交互（只读/diff/markdown 预览/虚拟文档为 false） */
	enabled: boolean;
}

/** gutter 断点交互 hook（装饰与点击均在本 hook 内自持） */
export function useBreakpointGutter(params: UseBreakpointGutterParams): void {
	const { editorRef, mountedTick, filePath, tabRootKey, folders, mainRootAbs, threadId, enabled } = params;
	const [, fetch] = useDapBreakpoints();
	// 装饰集合句柄（实例/文件切换时 clear 后重建）
	const collectionRef = useRef<MonacoEditorNS.IEditorDecorationsCollection | null>(null);
	// 当前断点本地镜像（服务端返回后覆盖）
	const breakpointsRef = useRef<BreakpointMark[]>([]);
	// 请求序号（文件快速切换/连续点击只采纳最后一次结果）
	const seqRef = useRef(0);
	// 文件归属实时引用（点击与刷新闭包读最新值）
	const fileRef = useRef({ filePath, tabRootKey, folders, mainRootAbs });
	fileRef.current = { filePath, tabRootKey, folders, mainRootAbs };
	// 交互开关与线程 id 实时引用
	const enabledRef = useRef(enabled);
	enabledRef.current = enabled;
	const threadIdRef = useRef(threadId);
	threadIdRef.current = threadId;

	/** 清空装饰与本地镜像 */
	const clear = useCallback(() => {
		breakpointsRef.current = [];
		collectionRef.current?.clear();
		collectionRef.current = null;
	}, []);

	/** 按断点列表重绘 glyph 装饰（超出行数条目丢弃） */
	const applyDecorations = useCallback(
		(items: BreakpointMark[]) => {
			breakpointsRef.current = items;
			const editor = editorRef.current;
			const model = editor?.getModel();
			// 实例或模型未就绪：本地镜像已更新，待重新挂载后刷新
			if (!editor || !model) {
				return;
			}
			const lineCount = model.getLineCount();
			const decos: MonacoEditorNS.IModelDeltaDecoration[] = items
				.filter((item) => item.line >= 1 && item.line <= lineCount)
				.map((item) => ({
					range: {
						startLineNumber: item.line,
						startColumn: 1,
						endLineNumber: item.line,
						endColumn: 1,
					},
					options: {
						glyphMarginClassName: breakpointGlyphClassName(item.verified),
						stickiness: 1,
					},
				}));
			collectionRef.current?.clear();
			collectionRef.current = editor.createDecorationsCollection(decos);
		},
		[editorRef]
	);

	/** 组装 RPC 请求体（线程缺失时传空串，窗口标识按当前 URL 解析） */
	const buildBody = useCallback(
		(op: BreakpointOp, file: string, line?: number) =>
			buildBreakpointBody({
				op,
				threadId: threadIdRef.current ?? '',
				file,
				line,
				yunaWinId: readYunaWinId(),
			}),
		[]
	);

	/** 拉取当前文件断点并重绘装饰 */
	const refresh = useCallback(async () => {
		const file = resolveBreakpointAbsolutePath(fileRef.current);
		const tid = threadIdRef.current;
		// 未启用/无路径/无线程：清空并跳过
		if (!enabledRef.current || !file || !tid) {
			clear();
			return;
		}
		const seq = ++seqRef.current;
		try {
			const response = await fetch({ data: buildBody('list', file) });
			// 已有更新请求返回：丢弃本次结果
			if (seq !== seqRef.current) {
				return;
			}
			const list = readBreakpointList(response?.data);
			if (list) {
				applyDecorations(list);
			}
		} catch {
			// RPC 失败保留现有装饰（下一次事件/切换再重试）
		}
	}, [fetch, buildBody, clear, applyDecorations]);

	/** 切换指定行断点（乐观更新，服务端返回列表为准） */
	const toggleBreakpoint = useCallback(
		async (line: number) => {
			const file = resolveBreakpointAbsolutePath(fileRef.current);
			const tid = threadIdRef.current;
			// 未启用/无路径/无线程/非法行：忽略点击
			if (!enabledRef.current || !file || !tid || !Number.isFinite(line) || line < 1) {
				return;
			}
			const current = breakpointsRef.current;
			const targetLine = Math.floor(line);
			const exists = current.some((item) => item.line === targetLine);
			const nextLines = toggleBreakpointLine(
				current.map((item) => item.line),
				targetLine
			);
			// 乐观渲染：保留已知条目的 verified 态，新增行按待确认态显示
			applyDecorations(
				nextLines.map((itemLine) => current.find((item) => item.line === itemLine) ?? { file, line: itemLine })
			);
			// 递增序号：本次操作成为最新请求，旧的在途刷新结果将失效
			const opSeq = seqRef.current + 1;
			seqRef.current = opSeq;
			try {
				const response = await fetch({ data: buildBody(exists ? 'remove' : 'set', file, targetLine) });
				// 已有更新的操作/刷新：丢弃本次结果
				if (opSeq !== seqRef.current) {
					return;
				}
				const data: unknown = response?.data;
				const list = readBreakpointList(data);
				// 服务端返回权威列表：直接覆盖（含 verified/pending 态）
				if (list) {
					applyDecorations(list);
					return;
				}
				// 请求失败：回滚为服务端现状
				if (!isRpcOk(data)) {
					await refresh();
				}
			} catch {
				// 请求异常且仍是最近操作：回滚为服务端现状
				if (opSeq === seqRef.current) {
					await refresh();
				}
			}
		},
		[fetch, buildBody, applyDecorations, refresh]
	);

	// 实例挂载/文件/线程变化：重拉本文件断点（清理时使在途请求失效）
	useEffect(() => {
		// 未启用：清空现有装饰，不发起请求
		if (!enabled) {
			clear();
			return undefined;
		}
		void refresh();
		return () => {
			seqRef.current += 1;
		};
	}, [enabled, filePath, tabRootKey, folders, mainRootAbs, threadId, mountedTick, refresh, clear]);

	// 调试状态事件：任何变更后重新拉取本文件断点（localhost 成本低）
	useEffect(() => {
		if (!enabled) {
			return undefined;
		}
		return subscribeDebugState(() => {
			void refresh();
		});
	}, [enabled, refresh]);

	// 点击 glyph 边距栏/行号栏切换断点（Ctrl+Click 正文跳转由 lspBridge 处理，互不影响）
	useEffect(() => {
		const editor = editorRef.current;
		if (!editor || !enabled) {
			return undefined;
		}
		const subscription = editor.onMouseDown((event) => {
			const targetType = event.target.type;
			// 非 gutter 命中区：交给 Monaco 默认行为
			if (targetType !== TARGET_GUTTER_GLYPH_MARGIN && targetType !== TARGET_GUTTER_LINE_NUMBERS) {
				return;
			}
			if (!event.event.leftButton) {
				return;
			}
			const line = event.target.position?.lineNumber;
			if (!line) {
				return;
			}
			event.event.preventDefault();
			event.event.stopPropagation();
			void toggleBreakpoint(line);
		});
		return () => {
			subscription.dispose();
		};
	}, [editorRef, enabled, mountedTick, toggleBreakpoint]);

	useEffect(() => {
		return () => {
			clear();
		};
	}, [clear]);
}
