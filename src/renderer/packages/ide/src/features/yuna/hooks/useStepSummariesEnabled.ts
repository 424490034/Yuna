/** 订阅「逐条工具步摘要」显示开关：设置页写入与跨窗口变更都能实时同步。 */

import { useEffect, useState } from 'react';
import {
	STEP_SUMMARIES_CHANGED_EVENT,
	readStepSummariesEnabled,
} from '../utils/preferencesSettings';

/** 读取并订阅逐条工具步摘要开关；变更时触发重渲染 */
export function useStepSummariesEnabled(): boolean {
	const [enabled, setEnabled] = useState<boolean>(() => readStepSummariesEnabled());

	useEffect(() => {
		/** 从偏好存储重新读取并同步状态 */
		const sync = () => {
			setEnabled(readStepSummariesEnabled());
		};
		window.addEventListener(STEP_SUMMARIES_CHANGED_EVENT, sync);
		window.addEventListener('storage', sync);
		return () => {
			window.removeEventListener(STEP_SUMMARIES_CHANGED_EVENT, sync);
			window.removeEventListener('storage', sync);
		};
	}, []);

	return enabled;
}
