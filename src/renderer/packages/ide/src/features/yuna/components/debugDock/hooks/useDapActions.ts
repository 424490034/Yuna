// info Dock 动作控制：执行类 action（flow/terminate/evaluate/output/launch/attach）统一 loading 与错误提示
// info 审批卡由既有 tool_approval_request 事件弹出，此处只负责请求生命周期

import { App } from 'antd';
import { useCallback, useState } from 'react';
import { buildDapActionBody, useDapAction } from '../../../../../../../agent-chat/src/apis/dap';
import { useI18n } from '../../../../../../../agent-chat/src/i18n';
import type { IdeDapSessionSnapshot } from '../../../../../../../agent-chat/src/types/ipcTypes';
import { buildAttachParams, buildLaunchParams } from '../debugDockUtils';
import type { DapLaunchFormValues } from '../types';

/** 动作控制器返回值 */
export interface DapActionsController {
	/** 正在执行的 action 名（null 表示空闲） */
	busyAction: string | null;
	/** 调试输出文本 */
	outputText: string;
	/** 求值结果文本 */
	evalResult: string;
	/** 执行流控 action（continue/pause/step_*） */
	runFlow: (action: string) => Promise<boolean>;
	/** 终止会话 */
	terminate: () => Promise<boolean>;
	/** 求值 */
	evaluate: (expression: string) => Promise<boolean>;
	/** 拉取调试输出并追加 */
	fetchOutput: () => Promise<void>;
	/** 清空输出 */
	clearOutput: () => void;
	/** 启动新会话 */
	launch: (values: DapLaunchFormValues) => Promise<boolean>;
	/** 附加到进程 */
	attach: (values: DapLaunchFormValues) => Promise<boolean>;
}

/**
 * 动作控制器。
 * @param threadId 当前聊天线程 id
 * @param session 当前生效会话
 */
export function useDapActions(threadId: string, session: IdeDapSessionSnapshot | null): DapActionsController {
	// info antd 消息实例（App 上下文内）
	const { message } = App.useApp();
	// info i18n
	const { t } = useI18n();
	// info 执行 action 请求
	const [, fetchAction] = useDapAction();

	// info 正在执行的 action 名 + 输出/求值文本
	const [busyAction, setBusyAction] = useState<string | null>(null);
	const [outputText, setOutputText] = useState('');
	const [evalResult, setEvalResult] = useState('');

	// info 会话 id（用于请求体）
	const sessionId = session?.id;

	// info 通用 action 执行：返回结果文本，失败提示并返回 null（launch/attach 不绑定既有会话）
	const runAction = useCallback(
		async (action: string, params?: Record<string, unknown>, withSession = true): Promise<string | null> => {
			setBusyAction(action);
			try {
				const res = await fetchAction({
					data: buildDapActionBody({
						threadId,
						...(withSession && sessionId !== undefined ? { sessionId } : {}),
						action,
						...(params !== undefined ? { params } : {}),
					}),
				});
				const payload = res.data;
				if (!payload?.ok || !payload.result) {
					message.error(payload?.message ?? payload?.error ?? t('agent.debug.actionFailed', { action }));
					return null;
				}
				return payload.result.text;
			} catch {
				message.error(t('agent.debug.actionFailed', { action }));
				return null;
			} finally {
				setBusyAction(null);
			}
		},
		[fetchAction, threadId, sessionId, message, t],
	);

	// info 流控 action
	const runFlow = useCallback(
		async (action: string): Promise<boolean> => (await runAction(action, {})) !== null,
		[runAction],
	);

	// info 终止会话
	const terminate = useCallback(async (): Promise<boolean> => (await runAction('terminate', {})) !== null, [runAction]);

	// info 求值（结果写入求值区）
	const evaluate = useCallback(
		async (expression: string): Promise<boolean> => {
			const text = await runAction('evaluate', { expression });
			if (text === null) return false;
			setEvalResult(text);
			return true;
		},
		[runAction],
	);

	// info 拉取调试输出并追加到输出区
	const fetchOutput = useCallback(async (): Promise<void> => {
		const text = await runAction('output', {});
		if (text === null) return;
		setOutputText((prev) => (prev ? `${prev}\n${text}` : text));
	}, [runAction]);

	// info 清空输出
	const clearOutput = useCallback(() => setOutputText(''), []);

	// info 启动新会话（不携带既有 sessionId）
	const launch = useCallback(
		async (values: DapLaunchFormValues): Promise<boolean> =>
			(await runAction('launch', buildLaunchParams(values), false)) !== null,
		[runAction],
	);

	// info 附加到进程（不携带既有 sessionId）
	const attach = useCallback(
		async (values: DapLaunchFormValues): Promise<boolean> =>
			(await runAction('attach', buildAttachParams(values), false)) !== null,
		[runAction],
	);

	return {
		busyAction,
		outputText,
		evalResult,
		runFlow,
		terminate,
		evaluate,
		fetchOutput,
		clearOutput,
		launch,
		attach,
	};
}
