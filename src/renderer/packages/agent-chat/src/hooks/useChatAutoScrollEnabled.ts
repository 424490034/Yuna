import { useEffect, useState } from 'react';
import {
	CHAT_AUTO_SCROLL_CHANGED_EVENT,
	readChatAutoScrollEnabled,
} from '../utils/preferencesSettings';

/**
 * 订阅「会话自动滚动」偏好：设置页写入与跨窗口 storage 变更都能实时同步。
 * 供不在 AppShellSettings 上下文内的嵌入式对话面板使用。
 */
export function useChatAutoScrollEnabled(): boolean {
	const [enabled, setEnabled] = useState<boolean>(() => readChatAutoScrollEnabled());

	useEffect(() => {
		/** 从本地缓存重新读取并同步状态 */
		const sync = () => {
			setEnabled(readChatAutoScrollEnabled());
		};
		window.addEventListener(CHAT_AUTO_SCROLL_CHANGED_EVENT, sync);
		window.addEventListener('storage', sync);
		return () => {
			window.removeEventListener(CHAT_AUTO_SCROLL_CHANGED_EVENT, sync);
			window.removeEventListener('storage', sync);
		};
	}, []);

	return enabled;
}
