/** usePerfWatchdogDiagnostics — 拉取性能看门狗诊断快照（只读 RPC）。 */

import { useCallback, useEffect, useState } from 'react';
import { usePerfWatchdogSnapshot } from '../apis/perfWatchdog';
import type { PerfWatchdogSnapshotView } from '../types/perfWatchdogTypes';

/** 性能看门狗诊断快照状态 */
export interface PerfWatchdogDiagnosticsState {
	/** 快照（未成功读取时为空） */
	snapshot: PerfWatchdogSnapshotView | null;
	/** 是否正在读取 */
	loading: boolean;
	/** 明确错误文案 */
	error: string | null;
	/** 重新拉取 */
	refresh: () => Promise<void>;
}

/** 拉取一次快照并落到本地状态 */
export function usePerfWatchdogDiagnostics(): PerfWatchdogDiagnosticsState {
	/** 快照 */
	const [snapshot, setSnapshot] = useState<PerfWatchdogSnapshotView | null>(null);
	/** 加载态 */
	const [loading, setLoading] = useState(false);
	/** 错误文案 */
	const [error, setError] = useState<string | null>(null);
	/** 快照请求器 */
	const [, request] = usePerfWatchdogSnapshot();

	/** 读取并解析快照 */
	const refresh = useCallback(async () => {
		setLoading(true);
		try {
			const response = await request();
			const result = response?.data;
			if (result?.status === 'ok') {
				setSnapshot(result.snapshot);
				setError(null);
				return;
			}
			setSnapshot(null);
			setError(
				result?.status === 'error' ? result.message : '性能快照响应格式异常',
			);
		} catch {
			setSnapshot(null);
			setError('性能快照读取失败');
		} finally {
			setLoading(false);
		}
	}, [request]);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	return { snapshot, loading, error, refresh };
}
