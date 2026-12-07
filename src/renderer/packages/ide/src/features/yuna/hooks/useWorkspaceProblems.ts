/**
 * useWorkspaceProblems — 工作区问题聚合数据流（问题面板）。
 *
 * 订阅 Monaco markers 变化，聚合为错误优先的问题列表，并按工作区归属解析出可供跳转的
 * 相对路径与 rootKey（越界文件不进入列表）。纯整形逻辑在 utils/problemsCore。
 */
import { startTransition, useEffect, useMemo, useState } from 'react';
import { buildProblemItems, countProblems, type ProblemCounts, type RawProblemMarker } from '../utils/problemsCore';
import {
  onDidChangeMonacoMarkers,
  readMonacoMarkers,
  subscribeMonacoRuntime,
} from '../utils/monacoRuntime';
import { resolveModelTarget } from '../components/editor/lspBridge';
import type { YunaFolder } from '../utils/workspaceFolders';

/** 带工作区归属的问题项（可跳转） */
export interface WorkspaceProblem {
	/** 资源 uri 字符串 */
	resource: string;
	/** 工作区相对路径（POSIX 分隔） */
	rel: string;
	/** 归属根标识 */
	rootKey: string;
	/** 1 起始行号 */
	line: number;
	/** 1 起始列号 */
	column: number;
	/** 严重级别 */
	severity: 'error' | 'warning' | 'info';
	/** 消息 */
	message: string;
	/** 来源 */
	source: string;
}

/** 问题面板数据流结果 */
export interface WorkspaceProblemsState {
	/** 归属工作区的问题列表 */
	problems: WorkspaceProblem[];
	/** 各级别计数 */
	counts: ProblemCounts;
}

/** 读取当前全部模型 markers（Monaco 未加载时为空数组） */
function readMarkers(): RawProblemMarker[] {
	return readMonacoMarkers();
}

/** markers 变更聚合窗口（ms）：合并 LSP 启动期高频刷新，避免每次全量重建问题列表 */
const PROBLEMS_MARKERS_DEBOUNCE_MS = 120;

/** 工作区问题数据流（markers → 归属过滤 → 计数） */
export function useWorkspaceProblems(folders: YunaFolder[], workspaceRoot: string | null): WorkspaceProblemsState {
	// info 首帧不读取全量 markers：命中大量诊断时同步构建会阻塞资源管理器首屏
	const [markers, setMarkers] = useState<RawProblemMarker[]>([]);
	/** Monaco 运行时加载版本（加载后重新订阅 markers，避免首屏未加载时永久空列表） */
	const [runtimeVersion, setRuntimeVersion] = useState(0);

	useEffect(() => subscribeMonacoRuntime(() => setRuntimeVersion((value) => value + 1)), []);

	useEffect(() => {
		/** 合并窗口计时器 */
		let timer: ReturnType<typeof setTimeout> | null = null;
		/** 延迟读取 markers，并以可中断更新回填 */
		const scheduleRead = () => {
			if (timer !== null) {
				clearTimeout(timer);
			}
			timer = setTimeout(() => {
				timer = null;
				const next = readMarkers();
				startTransition(() => setMarkers(next));
			}, PROBLEMS_MARKERS_DEBOUNCE_MS);
		};
		scheduleRead();
		const subscription = onDidChangeMonacoMarkers(scheduleRead);
		return () => {
			if (timer !== null) {
				clearTimeout(timer);
			}
			subscription.dispose();
		};
	}, [runtimeVersion]);

	return useMemo(() => {
		const problems: WorkspaceProblem[] = [];
		for (const item of buildProblemItems(markers)) {
			const target = resolveModelTarget(item.resource, folders, workspaceRoot ?? '');
			if (!target) {
				continue;
			}
			problems.push({ ...item, rel: target.rel, rootKey: target.rootKey });
		}
		return { problems, counts: countProblems(problems) };
	}, [markers, folders, workspaceRoot]);
}
