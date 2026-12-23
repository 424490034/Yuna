/**
 * 设置域订阅入口：store + 选择器按域读取切片，域内值/回调引用稳定。
 * 单一域变化只通知该域消费者，避免整页与全部面板重渲染。
 */

import {
	createContext,
	useContext,
	useLayoutEffect,
	useRef,
	useSyncExternalStore,
	type ReactNode,
} from 'react';
import type { SettingsPageProps } from '../../types/settingsNav';
import { createSettingsDomainStore, type SettingsDomainStore } from './settingsDomainStore';
import type {
	AgentsSettingsDomain,
	CapabilitySettingsDomain,
	GeneralSettingsDomain,
	McpSettingsDomain,
	ModelsSettingsDomain,
	SearchSettingsDomain,
	ToolsSettingsDomain,
} from './settingsDomainTypes';

// 兼容导出：域切片类型仍从本文件导入
export type {
	AgentsSettingsDomain,
	CapabilitySettingsDomain,
	GeneralSettingsDomain,
	McpSettingsDomain,
	ModelsSettingsDomain,
	SearchSettingsDomain,
	ToolsSettingsDomain,
} from './settingsDomainTypes';

// 设置域 store 引用（引用恒定，不随设置字段变化）
const SettingsDomainStoreContext = createContext<SettingsDomainStore | null>(null);

interface SettingsDomainStoreProviderProps {
	/** 设置域 store（引用恒定） */
	store: SettingsDomainStore;
	children: ReactNode;
}

/** 提供设置域 store 引用：值恒定，子层不因设置字段变化重渲染 */
export function SettingsDomainStoreProvider(props: SettingsDomainStoreProviderProps) {
	return (
		<SettingsDomainStoreContext.Provider value={props.store}>{props.children}</SettingsDomainStoreContext.Provider>
	);
}

interface SettingsDomainsProviderProps {
	/** 设置页完整属性（作为各域切片数据源） */
	value: SettingsPageProps;
	children: ReactNode;
}

/**
 * 设置域 Provider（受控壳层版本）：每次传入完整属性并写入 store。
 * 提交后于布局阶段通知订阅者，仅变更域消费者同步到新值。
 */
export function SettingsDomainsProvider(props: SettingsDomainsProviderProps) {
	const { value, children } = props;
	// store 仅创建一次，跨渲染保持引用稳定
	const storeRef = useRef<SettingsDomainStore | null>(null);
	if (!storeRef.current) {
		storeRef.current = createSettingsDomainStore(value);
	}
	const store = storeRef.current;
	// 渲染期同步最新切片，子层首帧即可读到新值
	store.publish(value);
	// 布局阶段通知：画前完成，变更域面板同步刷新且不闪旧值
	useLayoutEffect(() => {
		store.notify();
	});

	return <SettingsDomainStoreContext.Provider value={store}>{children}</SettingsDomainStoreContext.Provider>;
}

/** 读取设置域 store（缺失时抛出，避免静默无数据） */
function useSettingsDomainStore(): SettingsDomainStore {
	const store = useContext(SettingsDomainStoreContext);
	if (!store) {
		throw new Error('useSettingsDomainStore: missing provider');
	}
	return store;
}

/** 读取通用设置域 */
export function useGeneralSettingsDomain(): GeneralSettingsDomain {
	const store = useSettingsDomainStore();
	return useSyncExternalStore(store.subscribe, store.getGeneral, store.getGeneral);
}

/** 读取模型设置域 */
export function useModelsSettingsDomain(): ModelsSettingsDomain {
	const store = useSettingsDomainStore();
	return useSyncExternalStore(store.subscribe, store.getModels, store.getModels);
}

/** 读取智能体设置域 */
export function useAgentsSettingsDomain(): AgentsSettingsDomain {
	const store = useSettingsDomainStore();
	return useSyncExternalStore(store.subscribe, store.getAgents, store.getAgents);
}

/** 读取搜索设置域 */
export function useSearchSettingsDomain(): SearchSettingsDomain {
	const store = useSettingsDomainStore();
	return useSyncExternalStore(store.subscribe, store.getSearch, store.getSearch);
}

/** 读取能力（外部调用）设置域 */
export function useCapabilitySettingsDomain(): CapabilitySettingsDomain {
	const store = useSettingsDomainStore();
	return useSyncExternalStore(store.subscribe, store.getCapability, store.getCapability);
}

/** 读取 MCP 设置域 */
export function useMcpSettingsDomain(): McpSettingsDomain {
	const store = useSettingsDomainStore();
	return useSyncExternalStore(store.subscribe, store.getMcp, store.getMcp);
}

/** 读取工具设置域 */
export function useToolsSettingsDomain(): ToolsSettingsDomain {
	const store = useSettingsDomainStore();
	return useSyncExternalStore(store.subscribe, store.getTools, store.getTools);
}
