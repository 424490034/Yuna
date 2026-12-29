/**
 * 生态设置页：聚合发现清单、技能、插件、MCP、规则与工作区钩子。
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import type { AgentCustomization } from '../../../types/agentSettingsTypes';
import { useEcosystemRpc } from '../../../apis/ecosystem';
import {
  getPendingDshOfficialItem,
  subscribeDshOfficialItem,
} from '../../../extensions/dshOfficialItemNavigation';
import { settingsOverlayConfirm } from '../SettingsOverlayShells';
import { SettingsCapabilitySourcesPanel } from '../SettingsCapabilitySourcesPanel';
import { EcosystemDiscoveryTab } from './EcosystemDiscoveryTab';
import { EcosystemHooksTab } from './EcosystemHooksTab';
import { Lead, Panel, TabBar, TabButton, ErrorText } from './ecosystemPanel.styles';

/** Tab 标识 */
export type EcosystemTabId = 'discovery' | 'sources' | 'skills' | 'plugins' | 'mcp' | 'rules' | 'hooks';

/** Tab 顺序（来源视图紧跟发现清单） */
const TAB_ORDER: EcosystemTabId[] = ['discovery', 'sources', 'skills', 'plugins', 'mcp', 'rules', 'hooks'];

/** 组件入参 */
export interface EcosystemPanelProps {
	/** 当前智能体配置 */
	value: AgentCustomization;
	/** 配置变更 */
	onChange: (next: AgentCustomization) => void;
	/** 初始 tab（市场页「管理」跳转落点；缺省走 discovery） */
	initialTab?: EcosystemTabId;
	/** 技能 Tab 内容 */
	renderSkills: () => ReactNode;
	/** 插件 Tab 内容 */
	renderPlugins: () => ReactNode;
	/** MCP Tab 内容 */
	renderMcp: () => ReactNode;
	/** 规则/子代理/命令 Tab 内容 */
	renderRules: () => ReactNode;
}

/**
 * 生态设置页
 */
export function EcosystemPanel(props: EcosystemPanelProps) {
	const {
		value,
		onChange,
		initialTab,
		renderSkills,
		renderPlugins,
		renderMcp,
		renderRules,
	} = props;
	const { t } = useI18n();
	// info 官方条目深链：待处理条目落在插件标签，挂载首帧即落到 plugins 避免先闪发现页
	const pendingOfficialItem = useSyncExternalStore(
		subscribeDshOfficialItem,
		getPendingDshOfficialItem,
		getPendingDshOfficialItem,
	);
	const [tab, setTab] = useState<EcosystemTabId>(() =>
		getPendingDshOfficialItem() ? 'plugins' : initialTab ?? 'discovery',
	);
	useEffect(() => {
		if (pendingOfficialItem) {
			setTab('plugins');
		}
	}, [pendingOfficialItem]);
	const { data, loading, call } = useEcosystemRpc();
	const [actionError, setActionError] = useState<string | null>(null);
	const callRef = useRef(call);
	callRef.current = call;

	useEffect(() => {
		void callRef.current('getState').catch(() => undefined);
	}, []);

	/** 执行动作并刷新状态 */
	const runAction = useCallback(
		async (action: 'getState' | 'refresh' | 'clearHooksApproval') => {
			setActionError(null);
			try {
				const response = await call(action);
				if (response.ok === false) {
					setActionError(response.error ?? t('ecosystem.common.failed'));
				}
			} catch (error) {
				setActionError(error instanceof Error ? error.message : String(error));
			}
		},
		[call, t],
	);

	const refresh = useCallback(() => {
		void runAction('refresh');
	}, [runAction]);

	/** 清除工作区钩子授权：破坏性操作，先统一确认（挂窗口根）再执行 */
	const clearApproval = useCallback(() => {
		settingsOverlayConfirm({
			title: t('ecosystem.hooks.clearApproval'),
			okText: t('common.confirm'),
			cancelText: t('common.cancel'),
			danger: true,
			onOk: () => runAction('clearHooksApproval'),
		});
	}, [runAction, t]);

	const hooksEnabled = value.hooksEnabled === true;

	return (
		<Panel>
			<TabBar role="tablist" aria-label={t('ecosystem.tabsAria')}>
				{TAB_ORDER.map((id) => (
					<TabButton
						key={id}
						type="button"
						role="tab"
						aria-selected={tab === id}
						$active={tab === id}
						onClick={() => setTab(id)}
					>
						{t(`ecosystem.tab.${id}`)}
					</TabButton>
				))}
			</TabBar>
			<Lead>{t('ecosystem.viewSplit')}</Lead>
			{actionError ? <ErrorText role="alert">{actionError}</ErrorText> : null}
			{tab === 'discovery' ? (
				<EcosystemDiscoveryTab snapshot={data?.discovery} loading={loading} onRefresh={refresh} />
			) : null}
			{tab === 'sources' ? (
				<SettingsCapabilitySourcesPanel value={value} onChange={onChange} />
			) : null}
			{tab === 'hooks' ? (
				<EcosystemHooksTab
					status={data?.hooks}
					loading={loading}
					enabled={hooksEnabled}
					onToggleEnabled={(next) => onChange({ ...value, hooksEnabled: next })}
					onRefresh={refresh}
					onClearApproval={clearApproval}
				/>
			) : null}
			{tab === 'skills' ? renderSkills() : null}
			{tab === 'plugins' ? renderPlugins() : null}
			{tab === 'mcp' ? renderMcp() : null}
			{tab === 'rules' ? renderRules() : null}
		</Panel>
	);
}
