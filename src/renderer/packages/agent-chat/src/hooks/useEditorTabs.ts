import { readLocal } from '../utils/localStore';
import { useCallback, useRef, useState } from 'react';
import type { editor as MonacoEditorNS } from 'monaco-editor';
import { type EditorTab } from '../components/editor/EditorTabBar';
import { editorValueStore } from '../utils/editorValueStore';

export type EditorPtySession = { id: string; title: string };

export type EditorInlineDiffState = {
	filePath: string;
	originalContent: string;
	diff: string;
	revealLine?: number;
	revealEndLine?: number;
	reviewMode: 'snapshot' | 'readonly';
	/** 可选右侧版本内容（提交历史 diff 用：提供时 DiffEditor 右侧以此为准，而非 tab 当前内容） */
	modifiedContent?: string;
};

export const EDITOR_TERMINAL_HEIGHT_KEY = 'yuna:editor-terminal-height-v1';

const editorTerminalHeightLsKey = (isolatedEditorSurface: boolean): string =>
	isolatedEditorSurface ? `void-shell:editor:${EDITOR_TERMINAL_HEIGHT_KEY}` : EDITOR_TERMINAL_HEIGHT_KEY;
export const EDITOR_TERMINAL_H_MIN = 120;
export const EDITOR_TERMINAL_H_MAX_RATIO = 0.65;

export function clampEditorTerminalHeight(h: number): number {
	if (typeof window === 'undefined') return Math.max(EDITOR_TERMINAL_H_MIN, Math.round(h));
	const max = Math.max(EDITOR_TERMINAL_H_MIN + 40, Math.floor(window.innerHeight * EDITOR_TERMINAL_H_MAX_RATIO));
	return Math.min(max, Math.max(EDITOR_TERMINAL_H_MIN, Math.round(h)));
}

function readEditorTerminalHeightPx(lsKey: string): number {
	try {
		if (typeof window === 'undefined') return 220;
		const raw = readLocal(lsKey);
		if (raw) {
			const n = Number(raw);
			if (Number.isFinite(n) && n > 0) return clampEditorTerminalHeight(n);
		}
	} catch {
		/* ignore */
	}
	return clampEditorTerminalHeight(Math.round(Math.min(window.innerHeight * 0.3, 280)));
}

/**
 * 管理编辑器标签页、文件内容、内联 diff、终端会话状态。
 * Monaco editor ref 也在此持有，供 App.tsx 中的文件操作使用。
 */
export function useEditorTabs(opts?: { isolatedEditorSurface?: boolean }) {
	const terminalHeightLsKey = editorTerminalHeightLsKey(opts?.isolatedEditorSurface === true);
	const [openTabs, setOpenTabs] = useState<EditorTab[]>([]);
	const [activeTabId, setActiveTabId] = useState<string | null>(null);
	const [filePath, setFilePath] = useState('');
	/** 缓冲文本读取（外部 store：打字只通知局部订阅者，不触发根组件重渲染） */
	const getEditorValue = useCallback(() => editorValueStore.get(), []);
	/** 缓冲文本写入（引用稳定） */
	const setEditorValue = editorValueStore.set;
	const [editorInlineDiffByPath, setEditorInlineDiffByPath] = useState<
		Record<string, EditorInlineDiffState>
	>({});
	const [saveToastKey, setSaveToastKey] = useState(0);
	const [saveToastVisible, setSaveToastVisible] = useState(false);

	const [editorTerminalVisible, setEditorTerminalVisible] = useState(true);
	const [editorTerminalHeightPx, setEditorTerminalHeightPx] = useState(() =>
		readEditorTerminalHeightPx(terminalHeightLsKey)
	);
	const [editorTerminalSessions, setEditorTerminalSessions] = useState<EditorPtySession[]>([]);
	const [activeEditorTerminalId, setActiveEditorTerminalId] = useState<string | null>(null);

	const monacoEditorRef = useRef<MonacoEditorNS.IStandaloneCodeEditor | null>(null);
	const editorLoadRequestRef = useRef(0);
	/** 打开文件后待定位的行列范围（1-based；start/end 为行，startColumn/endColumn 为列，缺省列=行首） */
	const pendingEditorHighlightRangeRef = useRef<{
		start: number;
		end: number;
		startColumn?: number;
		endColumn?: number;
	} | null>(null);
	/** 定位触发序号：内容落模型后自增以驱动定位 effect（修复同一文件复点不定位的中间态竞态） */
	const [revealTick, setRevealTick] = useState(0);
	/** 请求一次编辑器定位（须在目标内容已写入模型后调用） */
	const bumpReveal = useCallback(() => setRevealTick((t) => t + 1), []);

	return {
		openTabs,
		setOpenTabs,
		activeTabId,
		setActiveTabId,
		filePath,
		setFilePath,
		getEditorValue,
		setEditorValue,
		editorInlineDiffByPath,
		setEditorInlineDiffByPath,
		saveToastKey,
		setSaveToastKey,
		saveToastVisible,
		setSaveToastVisible,
		editorTerminalVisible,
		setEditorTerminalVisible,
		editorTerminalHeightPx,
		setEditorTerminalHeightPx,
		editorTerminalSessions,
		setEditorTerminalSessions,
		activeEditorTerminalId,
		setActiveEditorTerminalId,
		monacoEditorRef,
		editorLoadRequestRef,
		pendingEditorHighlightRangeRef,
		revealTick,
		bumpReveal,
		editorTerminalHeightLsKey: terminalHeightLsKey,
	};
}
