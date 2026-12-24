/**
 * EditorPaneBoot — 编辑器面板引导骨架屏（进度文案 + 已等待时长）。
 *
 * 背景：editor 布局首开时，面板挂载被扩展宿主引导门禁把守（最多 20s 超时降级）。
 * 历史实现只有一个无信息空 div + spinner，冷启动数秒的等待被用户感知为「页面卡死」。
 * 本组件按引导阶段渲染进度文案并每秒刷新已等待时长，让等待可见、可预期。
 */
import { memo, useEffect, useState } from 'react';

import {
	getExtHostBootProgress,
	getExtHostBootStatus,
	subscribeExtHostBootStatus,
	type ExtHostBootStatus,
} from '../../../../../../agent-chat/src/extensions/extHostBoot';

/** 阶段文案键（i18n 由调用方注入的 t 承载；本组件输出结构化字段） */
export type EditorPaneBootPhase =
	| 'idle'
	| 'host-spawn'
	| 'host-initialize'
	| 'extensions-ready'
	| 'ready'
	| 'failed';

/** 组件属性 */
export type EditorPaneBootProps = {
	/** 引导超时上限（毫秒；用于显示「约 N 秒」预期） */
	timeoutMs?: number;
};

/** 阶段 → 文案（zh；i18n 收口在调用侧时可直接替换） */
function phaseLabel(phase: EditorPaneBootPhase): string {
	switch (phase) {
		case 'host-spawn':
			return '正在启动扩展宿主…';
		case 'host-initialize':
			return '正在初始化语言服务…';
		case 'extensions-ready':
			return '正在加载扩展…';
		case 'failed':
			return '扩展服务不可用，正在降级为无扩展模式…';
		default:
			return '正在准备编辑器…';
	}
}

/** 引导状态 → 阶段（boot 模块状态映射） */
function statusToPhase(status: ExtHostBootStatus): EditorPaneBootPhase {
	if (status === 'ready') return 'ready';
	if (status === 'failed') return 'failed';
	return getExtHostBootProgress().phase;
}

/**
 * 编辑器面板引导骨架屏：进度文案 + 已等待秒数，每秒刷新。
 * 引导 ready/failed 后文案收敛，由调用方在门禁放行时卸载本组件。
 */
export const EditorPaneBoot = memo(function EditorPaneBoot({ timeoutMs = 20_000 }: EditorPaneBootProps) {
	const [phase, setPhase] = useState<EditorPaneBootPhase>(() => statusToPhase(getExtHostBootStatus()));
	const [elapsedSec, setElapsedSec] = useState(0);

	// info 订阅引导状态变化（ready/failed 即收敛文案）
	useEffect(
		() =>
			subscribeExtHostBootStatus(() => {
				setPhase(statusToPhase(getExtHostBootStatus()));
			}),
		[],
	);

	// info 每秒刷新已等待时长（loading 期间显示「已等待 Ns / 约 Ns」）
	useEffect(() => {
		const timer = setInterval(() => {
			setElapsedSec((prev) => prev + 1);
		}, 1000);
		return () => {
			clearInterval(timer);
		};
	}, []);

	const expectedSec = Math.round(timeoutMs / 1000);
	const label = phaseLabel(phase);

	return (
		<div className='ref-editor-pane-boot ref-editor-pane-boot--progress' aria-busy='true' role='status'>
			<span className='ref-media-preview-spinner' aria-hidden='true' />
			<span className='ref-editor-pane-boot__label'>{label}</span>
			{phase !== 'ready' && phase !== 'failed' ? (
				<span className='ref-editor-pane-boot__timer'>
					已等待 {elapsedSec}s（约 {expectedSec}s 内完成）
				</span>
			) : null}
		</div>
	);
});
