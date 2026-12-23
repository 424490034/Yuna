// info Dock 工具栏：launch/attach、流控、终止与求值入口；全部交互按 AGENTS 强制 loading

import { Button, Input } from 'antd';
import { useCallback, useState } from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import type { IdeDapSessionSnapshot } from '../../../../../../agent-chat/src/types/ipcTypes';
import { EvaluateField, InlineForm, Toolbar, ToolbarDivider, ToolbarGroup } from './debugDock.styles';

/** 工具栏 props */
export interface DebugToolbarProps {
	/** 当前生效会话 */
	session: IdeDapSessionSnapshot | null;
	/** 正在执行的 action 名 */
	busyAction: string | null;
	/** 打开 launch 配置弹窗 */
	onOpenLaunch: () => void;
	/** 打开 attach 配置弹窗 */
	onOpenAttach: () => void;
	/** 执行流控 action */
	onFlow: (action: string) => void;
	/** 终止会话 */
	onTerminate: () => void;
	/** 求值 */
	onEvaluate: (expression: string) => void;
}

/** 流控按钮定义（action 名 + i18n key） */
const FLOW_BUTTONS: ReadonlyArray<{ action: string; labelKey: string }> = [
	{ action: 'continue', labelKey: 'agent.debug.continue' },
	{ action: 'pause', labelKey: 'agent.debug.pause' },
	{ action: 'step_over', labelKey: 'agent.debug.stepOver' },
	{ action: 'step_in', labelKey: 'agent.debug.stepIn' },
	{ action: 'step_out', labelKey: 'agent.debug.stepOut' },
];

/** Dock 工具栏 */
export function DebugToolbar(props: DebugToolbarProps) {
	const { session, busyAction, onOpenLaunch, onOpenAttach, onFlow, onTerminate, onEvaluate } = props;
	const { t } = useI18n();
	// info 求值表达式草稿
	const [expression, setExpression] = useState('');
	// info 求值中
	const evaluating = busyAction === 'evaluate';
	// info 无会话时禁用流控类动作
	const flowDisabled = session === null || busyAction !== null;

	// info 提交求值（空表达式不发起请求）
	const handleEvaluate = useCallback(() => {
		const trimmed = expression.trim();
		if (!trimmed) return;
		onEvaluate(trimmed);
	}, [expression, onEvaluate]);

	return (
		<Toolbar>
			<ToolbarGroup>
				<Button size="small" onClick={onOpenLaunch}>
					{t('agent.debug.launch')}
				</Button>
				<Button size="small" onClick={onOpenAttach}>
					{t('agent.debug.attach')}
				</Button>
			</ToolbarGroup>
			<ToolbarDivider />
			<ToolbarGroup>
				{FLOW_BUTTONS.map((item) => (
					<Button
						key={item.action}
						size="small"
						disabled={flowDisabled}
						loading={busyAction === item.action}
						onClick={() => onFlow(item.action)}
					>
						{t(item.labelKey)}
					</Button>
				))}
				<Button
					size="small"
					danger
					disabled={flowDisabled}
					loading={busyAction === 'terminate'}
					onClick={onTerminate}
				>
					{t('agent.debug.terminate')}
				</Button>
			</ToolbarGroup>
			<ToolbarDivider />
			<InlineForm>
				<EvaluateField>
					<Input
						size="small"
						value={expression}
						placeholder={t('agent.debug.expressionPlaceholder')}
						onChange={(event) => setExpression(event.target.value)}
						onPressEnter={handleEvaluate}
					/>
				</EvaluateField>
				<Button size="small" loading={evaluating} disabled={session === null || busyAction !== null} onClick={handleEvaluate}>
					{t('agent.debug.evaluate')}
				</Button>
			</InlineForm>
		</Toolbar>
	);
}
