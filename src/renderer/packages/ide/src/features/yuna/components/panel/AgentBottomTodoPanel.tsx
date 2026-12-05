/**
 * 附着在 ChatComposer 上方的 TODO 浮动面板。
 *
 * 布局模式由父组件在「即将展开」那一刻按当时的贴底状态锁定，展开期间不再随滚动切换：
 * - `pushup`：list 进入正常文档流，与 head 一起占据 commandStack 内布局，
 *   迫使上方 .ref-messages 区域变小；配合外层粘底逻辑，视觉表现为「消息被向上顶」。
 * - `overlay`：list 通过 absolute 定位浮在 head 之上，不占布局空间，与消息流完全解耦。
 *
 * 折叠态只显示 head，layoutMode 仅在展开时生效（list 不渲染时无视觉影响）。
 *
 * 数据由 AgentChatPanel 提供：合并 live blocks（流式中）与最近一条 assistant 消息中的
 * TodoWrite tool_call，得到「全局最新」的 TODO 状态。
 */
import { memo, useMemo } from 'react';
import type { TFunction } from '../../i18n';
import {
	matchPlanToTodos,
	type PlanTodoMatchPlanItem,
} from '../../utils/planTodoMatch';
import { selectTodoStageWindow } from '../../utils/todoStageWindowCore';

export type AgentTodoItem = {
	id: string;
	content: string;
	status: 'pending' | 'in_progress' | 'completed';
	activeForm?: string;
};

export type BottomTodoLayoutMode = 'pushup' | 'overlay';

type Props = {
	t: TFunction;
	todos: AgentTodoItem[];
	/**
	 * 计划态 TODO 列表；存在时以计划顺序作为展示成员源，
	 * 已匹配项沿用当前 todo 真实状态，未匹配项按 pending 展示。
	 */
	planItems?: readonly PlanTodoMatchPlanItem[];
	isCollapsed: boolean;
	onToggle: () => void;
	/**
	 * 展开时 list 的布局模式，由父组件在展开瞬间按当时的贴底状态锁定。
	 * 折叠态下此值无视觉效果（list 不渲染）。
	 */
	layoutMode: BottomTodoLayoutMode;
	/**
	 * 父组件已决定要卸载本面板，正在等待退场动画跑完。
	 * 为 true 时切到退场 keyframe；折叠态展开态都共用同一退场效果，让收起总是丝滑。
	 */
	isLeaving?: boolean;
};

export const AgentBottomTodoPanel = memo<Props>(function AgentBottomTodoPanel({
	t,
	todos,
	planItems,
	isCollapsed,
	onToggle,
	layoutMode,
	isLeaving = false,
}) {
	// info 计划项与执行项匹配结果；无计划时保持原有 todo 展示
	const planMatch = useMemo(
		() =>
			planItems && planItems.length > 0
				? matchPlanToTodos(planItems, todos)
				: null,
		[planItems, todos]
	);

	// info 计划模式下的展示列表：保留计划顺序，未匹配项回落 pending
	const displayTodos = useMemo<AgentTodoItem[]>(() => {
		if (!planMatch || !planItems) {
			return todos;
		}
		// info 计划下标 → 已匹配条目
		const matchedByPlan = new Map(
			planMatch.matched.map((entry) => [entry.planIndex, entry])
		);
		// info 计划下标 → 未匹配条目
		const unmatchedByPlan = new Map(
			planMatch.unmatched.map((entry) => [entry.planIndex, entry])
		);
		// info 按计划顺序合并后的展示列表
		const merged: AgentTodoItem[] = [];
		planItems.forEach((planItem, planIndex) => {
			// info 当前计划项的匹配结果
			const matched = matchedByPlan.get(planIndex);
			if (matched) {
				merged.push({
					id: `plan:${planIndex}:${planItem.id ?? 'item'}`,
					content: planItem.content,
					status: matched.status,
				});
				return;
			}
			if (unmatchedByPlan.has(planIndex)) {
				merged.push({
					id: `plan:${planIndex}:${planItem.id ?? 'item'}`,
					content: planItem.content,
					status: 'pending',
				});
			}
		});
		return merged;
	}, [planMatch, planItems, todos]);

	const stageWindow = useMemo(
		() => selectTodoStageWindow(displayTodos, { expanded: !isCollapsed }),
		[displayTodos, isCollapsed]
	);

	if (displayTodos.length === 0) {
		return null;
	}

	// info 头部完成度：计划模式统计计划项，否则沿用现有 todo 统计
	const doneCount = planMatch ? planMatch.tally.completed : stageWindow.completed;
	const totalCount = planMatch ? planMatch.tally.total : displayTodos.length;
	const hiddenCount = stageWindow.hidden;
	const isOpen = !isCollapsed;

	return (
		<div
			className="ref-bottom-todo-panel"
			data-state={isOpen ? 'expanded' : 'collapsed'}
			data-mode={layoutMode}
			data-leaving={isLeaving ? 'true' : undefined}
			aria-hidden={isLeaving || undefined}
		>
			{isOpen ? (
				<div className="ref-bottom-todo-list-frame" data-mode={layoutMode}>
					<div
						className="ref-bottom-todo-list-scroll"
						aria-label={t('agent.todoBottomPanel.stageWindow')}
					>
						{stageWindow.items.map((todo) => {
							const done = todo.status === 'completed';
							const active = todo.status === 'in_progress';
							return (
								<div
									key={todo.id}
									className={`ref-bottom-todo-item ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}
								>
									{active ? (
										<span className="ref-bottom-todo-spinner" aria-hidden />
									) : (
										<svg
											className="ref-bottom-todo-check"
											width="14"
											height="14"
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
									<span className="ref-bottom-todo-text">
										{active && todo.activeForm ? todo.activeForm : todo.content}
									</span>
								</div>
							);
						})}
					</div>
				</div>
			) : null}
			<button
				type="button"
				className="ref-bottom-todo-head"
				aria-expanded={isOpen}
				onClick={onToggle}
			>
				<svg
					className="ref-bottom-todo-head-icon"
					width="14"
					height="14"
					viewBox="0 0 16 16"
					fill="none"
					stroke="currentColor"
					strokeWidth="1.5"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden
				>
					<path d="M2 4h12" />
					<path d="M2 8h12" />
					<path d="M2 12h8" />
				</svg>
				<span className="ref-bottom-todo-head-label">
					{planMatch
						? t('agent.todoBottomPanel.tally', {
								done: doneCount,
								total: totalCount,
							})
						: t('agent.todoBottomPanel.summary', {
								done: doneCount,
								total: totalCount,
							})}
				</span>
				{hiddenCount > 0 ? (
					<span
						className="ref-bottom-todo-hidden"
						title={t('agent.todoBottomPanel.hiddenCount', {
							count: hiddenCount,
						})}
					>
						{t('agent.todoBottomPanel.hiddenCount', {
							count: hiddenCount,
						})}
					</span>
				) : null}
				<svg
					className={`ref-bottom-todo-head-chev${isOpen ? ' is-open' : ''}`}
					width="14"
					height="14"
					viewBox="0 0 16 16"
					fill="none"
					aria-hidden
				>
					<path
						d="M4 6l4 4 4-4"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			</button>
		</div>
	);
});
