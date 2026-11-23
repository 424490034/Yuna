import { useCallback, useEffect, useRef, useState } from 'react';
import { SettingsPromptPanel, type PromptCatalogItem } from './SettingsPromptPanel';

/**
 * SettingsPromptPanelContainer — 「提示词」面板数据容器
 * 负责 promptCatalog:list|setOverride|clearOverride RPC 调用与状态持有，
 * 面板本体保持纯展示（props 注入数据与操作回调）。
 */
type Props = {
	shell: NonNullable<Window['yunaShell']> | null;
};

export function SettingsPromptPanelContainer({ shell }: Props) {
	const [items, setItems] = useState<PromptCatalogItem[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	/** 拉取目录合并视图（条目 + 默认文本 + 覆盖状态） */
	const loadList = useCallback(async () => {
		if (!shell) {
			setError('no-shell');
			return;
		}
		setLoading(true);
		try {
			const result = (await shell.invoke('promptCatalog:list', {})) as
				| { ok?: boolean; items?: PromptCatalogItem[]; error?: string }
				| undefined;
			if (result?.ok && Array.isArray(result.items)) {
				setItems(result.items);
				setError(null);
			} else {
				setError(result?.error ?? 'list-failed');
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
		} finally {
			setLoading(false);
		}
	}, [shell]);

	// info 首拉守卫：render 期间直接触发（部分调试时序下挂载 effects 不 flush，
	// info render 触发不依赖 effect 提交时序；startedRef 保证仅发起一次）
	const startedRef = useRef(false);
	if (!startedRef.current) {
		startedRef.current = true;
		void loadList();
	}

	useEffect(() => {
		void loadList();
	}, [loadList]);

	// info 兜底重试：冷启动 waitBackendReady 门控可能吞掉首次请求（请求挂起无响应），
	// info 延迟二次拉取；幂等且仅在仍为空态时触发
	useEffect(() => {
		const timer = setTimeout(() => {
			if (!loading && items.length === 0 && !error) {
				void loadList();
			}
		}, 1500);
		return () => clearTimeout(timer);
	}, [loadList, loading, items.length, error]);

	// info 订阅主进程广播：任意窗口改动覆盖后刷新本窗口面板（prompt_catalog_updated）
	useEffect(() => {
		const unsub = shell?.subscribeChat?.((payload) => {
			const type = (payload as { type?: string } | null)?.type;
			if (type === 'prompt_catalog_updated') {
				void loadList();
			}
		});
		return () => {
			unsub?.();
		};
	}, [shell, loadList]);

	/** 保存覆盖（返回结果交面板控制按钮态） */
	const saveOverride = useCallback(
		async (key: string, text: string): Promise<{ ok: boolean; error?: string }> => {
			if (!shell) {
				return { ok: false, error: 'no-shell' };
			}
			try {
				const result = (await shell.invoke('promptCatalog:setOverride', { key, text })) as
					| { ok?: boolean; error?: string }
					| undefined;
				return { ok: result?.ok === true, error: result?.error };
			} catch (err) {
				return { ok: false, error: err instanceof Error ? err.message : String(err) };
			}
		},
		[shell],
	);

	/** 清除覆盖（恢复默认） */
	const clearOverride = useCallback(
		async (key: string): Promise<{ ok: boolean; error?: string }> => {
			if (!shell) {
				return { ok: false, error: 'no-shell' };
			}
			try {
				const result = (await shell.invoke('promptCatalog:clearOverride', { key })) as
					| { ok?: boolean; error?: string }
					| undefined;
				return { ok: result?.ok === true, error: result?.error };
			} catch (err) {
				return { ok: false, error: err instanceof Error ? err.message : String(err) };
			}
		},
		[shell],
	);

	/** 同步 IDE 工具提示词（IDE catalog → 动态注册；成功后刷新列表） */
	const syncToolPrompts = useCallback(async (): Promise<{ ok: boolean; total?: number; error?: string }> => {
		if (!shell) {
			return { ok: false, error: 'no-shell' };
		}
		try {
			const result = (await shell.invoke('promptCatalog:syncToolPrompts', {})) as
				| { ok?: boolean; total?: number; error?: string }
				| undefined;
			if (result?.ok) {
				void loadList();
			}
			return { ok: result?.ok === true, total: result?.total, error: result?.error };
		} catch (err) {
			return { ok: false, error: err instanceof Error ? err.message : String(err) };
		}
	}, [shell, loadList]);

	return (
		<SettingsPromptPanel
			items={items}
			loading={loading}
			error={error}
			onReload={() => void loadList()}
			onSaveOverride={saveOverride}
			onClearOverride={clearOverride}
			onSyncToolPrompts={syncToolPrompts}
		/>
	);
}
