// info OperatingFloor 按轮联网开关：纯本地状态，由发送链路按轮透传
import { useCallback, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

/** 按轮联网开关 Hook 输出 */
export interface UseOperatingFloorWebSearchResult {
	/** 当前是否允许本轮联网 */
	webSearch: boolean;
	/** 显式写入联网开关 */
	setWebSearch: Dispatch<SetStateAction<boolean>>;
	/** 翻转联网开关 */
	toggleWebSearch: () => void;
}

/**
 * OperatingFloor 按轮联网开关 Hook
 * @param initialValue 初始开关（缺省关闭）
 */
export function useOperatingFloorWebSearch(
	initialValue = false,
): UseOperatingFloorWebSearchResult {
	// info 联网开关状态（每轮发送时读取，不随会话持久化）
	const [webSearch, setWebSearch] = useState(initialValue);
	/** 翻转联网开关 */
	const toggleWebSearch = useCallback(() => {
		setWebSearch((prev) => !prev);
	}, []);

	return { webSearch, setWebSearch, toggleWebSearch };
}
