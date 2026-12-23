import { memo, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import type { SettingsPageProps } from '../../types/settingsNav';
import { SettingsDomainStoreProvider } from './settingsDomains';
import { createSettingsDomainStore, type SettingsDomainStore } from './settingsDomainStore';
import { SettingsPageContent } from './SettingsPageContent';

// info 兼容导出：历史调用方从本文件导入 SettingsNavId / ALL_SETTINGS_NAV_IDS / SettingsPageProps
export type { SettingsNavId, SettingsNavRequest, SettingsPageProps } from '../../types/settingsNav';
export { ALL_SETTINGS_NAV_IDS } from '../../types/settingsNav';

/**
 * 设置页根组件：域值写入 store，壳层仅依赖结构性 props。
 * 设置字段变化只更新所属域切片并通知该域面板，壳层与导航不重渲染。
 */
export const SettingsPage = memo(function SettingsPage(props: SettingsPageProps) {
	// info 关闭回调经 ref 读取最新实现，壳层内容仅在结构性 props 变化时重渲染
	const onCloseRef = useRef(props.onClose);
	onCloseRef.current = props.onClose;
	const handleClose = useCallback(() => onCloseRef.current(), []);

	// 域 store 仅创建一次（首帧以完整属性初始化），跨渲染保持引用稳定
	const storeRef = useRef<SettingsDomainStore | null>(null);
	if (!storeRef.current) {
		storeRef.current = createSettingsDomainStore(props);
	}
	const store = storeRef.current;
	// 渲染期同步各域切片：子层首帧即读到最新值
	store.publish(props);
	// 布局阶段通知订阅者：画前完成，仅变更域面板同步刷新且不闪旧值
	useLayoutEffect(() => {
		store.notify();
	});

	// 结构性 props：任一变化才重组壳层，域字段变化复用同一元素引用
	const { initialNav, threadId, threadTitle, workspaceRoot, shell, workspaceOpen, isPersistingSettings } = props;
	const shellElement = useMemo(
		() => (
			<SettingsDomainStoreProvider store={store}>
				<SettingsPageContent
					onClose={handleClose}
					initialNav={initialNav}
					threadId={threadId}
					threadTitle={threadTitle}
					workspaceRoot={workspaceRoot}
					shell={shell}
					workspaceOpen={workspaceOpen}
					isPersistingSettings={isPersistingSettings}
				/>
			</SettingsDomainStoreProvider>
		),
		[store, handleClose, initialNav, threadId, threadTitle, workspaceRoot, shell, workspaceOpen, isPersistingSettings],
	);

	return shellElement;
});
