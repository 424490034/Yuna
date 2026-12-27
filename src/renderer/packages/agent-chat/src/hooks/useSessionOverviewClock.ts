/** 会话总览抽屉的运行中耗时时钟：仅在 active 时每秒更新。 */
import { useEffect, useState } from 'react';

/** 返回当前时间戳；active 为 true 时立即刷新并每秒递增 */
export function useSessionOverviewClock(active: boolean): number {
	/** 当前时间 */
	const [now, setNow] = useState<number>(() => Date.now());
	useEffect(() => {
		if (!active) {
			return;
		}
		setNow(Date.now());
		const timer = setInterval(() => {
			setNow(Date.now());
		}, 1000);
		return () => clearInterval(timer);
	}, [active]);
	return now;
}
