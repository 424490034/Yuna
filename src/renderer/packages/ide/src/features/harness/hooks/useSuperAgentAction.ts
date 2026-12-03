/**
 * 动作 Hook：调用写路由，处理 busy 与错误（按钮按 busy 显示 loading）
 */
import { useCallback, useState } from 'react';
import {
	SuperAgentError,
	callSuperAgent,
	type RouteCallOptions,
} from '../apis/superAgentClient';
import type { SuperAgentRouteKey, SuperAgentRouteResponse } from '../../../../../../../shared/ide/superagent/api';

/** 动作状态 */
export interface ActionState {
	/** 是否执行中 */
	busy: boolean;
	/** 最近一次错误（成功后清空） */
	error: SuperAgentError | null;
}

/**
 * 创建一个写路由的动作执行器。
 * @param route 路由键
 * @returns [状态, 执行函数]
 */
export function useSuperAgentAction<K extends SuperAgentRouteKey>(
	route: K,
): [ActionState, (options?: RouteCallOptions<K>) => Promise<SuperAgentRouteResponse<K> | undefined>] {
	const [state, setState] = useState<ActionState>({ busy: false, error: null });

	/** 执行动作（失败返回 undefined 并记录错误，不抛出打断 UI；主动取消按静默收尾不报错） */
	const run = useCallback(
		async (options: RouteCallOptions<K> = {}): Promise<SuperAgentRouteResponse<K> | undefined> => {
			setState({ busy: true, error: null });
			try {
				const result = await callSuperAgent(route, options);
				setState({ busy: false, error: null });
				return result;
			} catch (err) {
				// info 主动中止（停止按钮取消在途请求）：静默收尾，不作为错误展示
				const code = (err as { code?: unknown })?.code;
				const aborted = code === 'ERR_CANCELED' || code === 'ECONNABORTED';
				if (aborted) {
					setState({ busy: false, error: null });
					return undefined;
				}
				const error = err instanceof SuperAgentError ? err : new SuperAgentError('issues', String(err));
				setState({ busy: false, error });
				return undefined;
			}
		},
		[route],
	);

	return [state, run];
}
