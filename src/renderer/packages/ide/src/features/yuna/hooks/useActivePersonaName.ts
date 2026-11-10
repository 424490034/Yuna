/**
 * useActivePersonaName — 对话框 + 菜单悬浮展示的当前生效人设名称。
 *
 * 仅在 + 菜单展开时拉取一次，避免常驻请求。
 */
import { useEffect, useState } from 'react';

/**
 * 读取当前生效人设名称
 * @param shell yunaShell
 * @param enabled 是否启用（+ 菜单展开时）
 * @returns 人设名称；未知时为空串
 */
export function useActivePersonaName(
	shell: NonNullable<Window['yunaShell']> | null | undefined,
	enabled: boolean,
	threadId?: string | null,
): string {
	const [name, setName] = useState('');

	useEffect(() => {
		if (!enabled || !shell) {
			return;
		}
		let cancelled = false;
		void (async () => {
			try {
				const result = (await shell.invoke('settings:agentPersonaEffective', {
					...(threadId ? { threadId } : {}),
				})) as
					| { ok?: boolean; summary?: { name?: string } }
					| undefined;
				if (!cancelled) {
					setName(result?.ok && typeof result.summary?.name === 'string' ? result.summary.name : '');
				}
			} catch {
				/* 读取失败保持空串，悬浮提示回退通用文案 */
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [shell, enabled, threadId]);

	return name;
}
