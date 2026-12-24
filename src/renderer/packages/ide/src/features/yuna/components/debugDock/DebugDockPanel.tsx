// info DAP Dock 面板（编辑器底栏内容）：会话/断点/适配器 + 线程栈/变量树 + 输出/求值/最近结果
// info 仅组装子组件与控制器，业务逻辑分散在 hooks 与子组件中

import { useCallback, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { useLastDebugResult } from '../../../../../../agent-chat/src/utils/debugStateStore';
import { YUNA_SCOPE_CLASS_NAME } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { DebugAdapterGuide } from './DebugAdapterGuide';
import { DebugBreakpointList } from './DebugBreakpointList';
import { DebugLaunchModal } from './DebugLaunchModal';
import { DebugOutputPanel } from './DebugOutputPanel';
import { DebugResultSection } from './DebugResultSection';
import { DebugSessionSelector } from './DebugSessionSelector';
import { DebugThreadStackPanel } from './DebugThreadStackPanel';
import { DebugToolbar } from './DebugToolbar';
import { DebugVariableTree } from './DebugVariableTree';
import { Column, DockBody, DockRoot, EmptyHint, GrowColumn, SectionHeader, SectionTitle } from './debugDock.styles';
import { useDapActions } from './hooks/useDapActions';
import { useDapAdaptersList } from './hooks/useDapAdapters';
import { useDapBreakpointsSync } from './hooks/useDapBreakpointsSync';
import { useDapInspect } from './hooks/useDapInspect';
import { useDapSessions } from './hooks/useDapSessions';
import type { DapLaunchDialogState, DapLaunchFormValues, DebugDockPanelProps } from './types';

/** DAP Dock 面板 */
export function DebugDockPanel({ threadId }: DebugDockPanelProps) {
	const { t } = useI18n();
	// info 面板根节点（弹窗挂载容器锚点）
	const rootRef = useRef<HTMLDivElement>(null);
	// info 效率控制器（会话/检查/动作/适配器/断点）
	const { sessions, selectedSession, selectSession } = useDapSessions(threadId);
	const { frames, frameId, selectFrame, scopes, tree, stackLoading, inspectLoading, expandingReference, expandVariable } =
		useDapInspect(threadId, selectedSession);
	const { busyAction, outputText, evalResult, runFlow, terminate, evaluate, fetchOutput, clearOutput, launch, attach } =
		useDapActions(threadId, selectedSession);
	const { adapters, loading: adaptersLoading } = useDapAdaptersList();
	const { breakpoints, loading: breakpointsLoading } = useDapBreakpointsSync(threadId);
	// info 最近一次调试结果（仅展示当前线程或进程级结果）
	const lastResult = useLastDebugResult();
	// info launch/attach 弹窗状态
	const [dialog, setDialog] = useState<DapLaunchDialogState>({ open: false, mode: 'launch' });

	// info 弹窗挂载容器：优先取最近的 yuna 作用域；IDE 主窗口无作用域容器时回落窗口根 #root，
	// info 避免挂到 document.body 被其他窗口/浮层遮挡（测试环境无 #root 时保持兜底）
	const getContainerNode = useCallback((): HTMLElement => {
		const scope = rootRef.current?.closest<HTMLElement>(`.${YUNA_SCOPE_CLASS_NAME}`);
		if (scope) return scope;
		return document.getElementById('root') ?? document.body;
	}, []);
	// info 打开 launch / attach 弹窗
	const openLaunch = useCallback(() => setDialog({ open: true, mode: 'launch' }), []);
	const openAttach = useCallback(() => setDialog({ open: true, mode: 'attach' }), []);
	// info 关闭弹窗
	const closeDialog = useCallback(() => setDialog((prev) => ({ ...prev, open: false })), []);
	// info 提交配置表单（成功才关闭）
	const handleSubmit = useCallback(
		async (values: DapLaunchFormValues) => {
			const ok = dialog.mode === 'launch' ? await launch(values) : await attach(values);
			if (ok) setDialog((prev) => ({ ...prev, open: false }));
		},
		[dialog.mode, launch, attach],
	);

	// info 动作回调（不阻塞渲染）
	const handleFlow = useCallback((action: string) => void runFlow(action), [runFlow]);
	const handleTerminate = useCallback(() => void terminate(), [terminate]);
	const handleFetchOutput = useCallback(() => void fetchOutput(), [fetchOutput]);
	const handleEvaluate = useCallback((expression: string) => void evaluate(expression), [evaluate]);

	// info 过滤跨线程结果，避免展示其它聊天线程的调试结果
	const visibleResult = useMemo(
		() => (lastResult && (!lastResult.threadId || lastResult.threadId === threadId) ? lastResult : null),
		[lastResult, threadId],
	);

	// info 配置提交中（launch/attach 共用）
	const submitting = busyAction === 'launch' || busyAction === 'attach';

	return (
		<DockRoot ref={rootRef}>
			<DebugToolbar
				session={selectedSession}
				busyAction={busyAction}
				onOpenLaunch={openLaunch}
				onOpenAttach={openAttach}
				onFlow={handleFlow}
				onTerminate={handleTerminate}
				onEvaluate={handleEvaluate}
			/>
			<DockBody>
				{/* info 左右栏按可用宽度自适应（窄底栏时收缩，避免挤压中间变量树） */}
				<Column $width="clamp(160px, 20%, 220px)">
					<DebugSessionSelector
						sessions={sessions}
						selectedSessionId={selectedSession?.id ?? null}
						onSelect={selectSession}
					/>
					<DebugBreakpointList items={breakpoints} loading={breakpointsLoading} />
					<DebugAdapterGuide adapters={adapters} loading={adaptersLoading} />
				</Column>
				<GrowColumn $border>
					<DebugThreadStackPanel
						session={selectedSession}
						frames={frames}
						frameId={frameId}
						stackLoading={stackLoading}
						onSelectFrame={selectFrame}
						scopes={scopes}
						inspectLoading={inspectLoading}
					/>
					<SectionHeader>
						<SectionTitle>{t('agent.debug.variables')}</SectionTitle>
					</SectionHeader>
					{tree ? (
						<DebugVariableTree
							nodes={tree.nodes}
							expandingReference={expandingReference}
							onExpand={expandVariable}
						/>
					) : (
						<EmptyHint>{t('agent.debug.noVariables')}</EmptyHint>
					)}
				</GrowColumn>
				<Column $width="clamp(200px, 26%, 280px)" $border>
					<DebugOutputPanel
						outputText={outputText}
						evalResult={evalResult}
						loading={busyAction === 'output'}
						onFetchOutput={handleFetchOutput}
						onClearOutput={clearOutput}
					/>
					<DebugResultSection record={visibleResult} />
				</Column>
			</DockBody>
			<DebugLaunchModal
				open={dialog.open}
				mode={dialog.mode}
				adapters={adapters}
				submitting={submitting}
				onCancel={closeDialog}
				onSubmit={handleSubmit}
				getContainerNode={getContainerNode}
			/>
		</DockRoot>
	);
}
