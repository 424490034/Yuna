/**
 * MarketPanel — 设置页市场页壳。
 * 页头（标题+副标题+本地安装+管理）/ TabBar 与搜索同行 / 全页投放遮罩 / 懒加载三 tab。
 * 投放遮罩：dragenter 出现 / dragleave 收敛 / drop 按文件类型路由到对应 tab 导入通道。
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dropdown } from 'antd';
import type { MenuProps } from 'antd';
import styled from 'styled-components';
import type { McpServerConfig } from '../../../types/mcpTypes';
import type { AgentCommand, AgentRule } from '../../../types/agentSettingsTypes';
import { useI18n } from '../../../i18n';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { createLazyRetry } from '../lazyRetry';
import {
	MarketTranslateContext,
	useMarketTranslate,
	type MarketTranslateLocale,
} from './marketTranslate';

/** 市场 tab id */
export type MarketTabId = 'skills' | 'mcp' | 'plugins' | 'local';

// info 四个 tab 挂载时才动态 import + 失败退避重试（规避 vite dev 重优化瞬时失效与 lazy 缓存 rejected）
const MarketSkillsTab = createLazyRetry(() => import('./MarketSkillsTab'), (m) => m.MarketSkillsTab);
const MarketMcpTab = createLazyRetry(() => import('./MarketMcpTab'), (m) => m.MarketMcpTab);
const MarketPluginsTab = createLazyRetry(() => import('./MarketPluginsTab'), (m) => m.MarketPluginsTab);
const MarketLocalTab = createLazyRetry(() => import('./MarketLocalTab'), (m) => m.MarketLocalTab);

/** 组件入参 */
export interface MarketPanelProps {
	/** 平台 shell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 工作区是否打开（插件 project scope 门禁） */
	workspaceOpen: boolean;
	/** IDE 专属 MCP server 列表 */
	mcpServers: McpServerConfig[];
	/** 宿主继承 MCP server 列表（市场已装判定） */
	inheritedMcpServers: McpServerConfig[];
	/** 写回 IDE MCP server 列表 */
	onChangeMcpServers: (servers: McpServerConfig[]) => void;
	/** 刷新 IDE MCP 状态 */
	onRefreshMcpStatuses: () => void;
	/** 刷新宿主继承 MCP 状态 */
	onRefreshInheritedMcpStatuses: () => void;
	/** MCP 安装后刷新继承 server 列表 */
	onRefreshInheritedMcpServers?: () => void | Promise<void>;
	/** 宿主继承技能 slug 集合（已装判定） */
	inheritedSkillSlugs: string[];
	/** 刷新磁盘技能 */
	onRefreshDiskSkills?: () => void;
	/** 市场安装后刷新继承技能 */
	onRefreshGlobalSkills?: () => void;
	/** 「管理」跳生态页对应 tab */
	onManage: (tab: 'skills' | 'plugins' | 'mcp') => void;
	/** 本地规则（本地 tab） */
	localRules: AgentRule[];
	/** 本地命令（本地 tab） */
	localCommands: AgentCommand[];
}

/** dragleave 收敛延迟（规避子元素间抖动） */
const DRAG_LEAVE_RESET_MS = 80;

/** 类型不符提示自动消失延迟 */
const DROP_HINT_MS = 2600;

/** 市场页根容器：作为投放遮罩的定位上下文（替代内联 position 样式） */
const MarketPanelRoot = styled.div`
	position: relative;
`;

/** 市场页壳组件 */
export function MarketPanel(props: MarketPanelProps) {
	const {
		shell,
		workspaceOpen,
		mcpServers,
		inheritedMcpServers,
		onChangeMcpServers,
		onRefreshMcpStatuses,
		onRefreshInheritedMcpStatuses,
		onRefreshInheritedMcpServers,
		inheritedSkillSlugs,
		onRefreshDiskSkills,
		onRefreshGlobalSkills,
		onManage,
		localRules,
		localCommands,
	} = props;
	const { t } = useI18n();
	// info 市场翻译状态（tab 级持有，切换 tab 不丢缓存）
	const marketTranslate = useMarketTranslate();
	// info 当前激活 tab（默认技能）
	const [tab, setTab] = useState<MarketTabId>('skills');
	// info 投放遮罩显隐
	const [dropActive, setDropActive] = useState(false);
	// info 类型不符短提示
	const [dropHint, setDropHint] = useState<string | null>(null);
	// info 技能拖拽预填来源（zip/目录路径）
	const [skillDropSource, setSkillDropSource] = useState<{ path: string; isZip: boolean } | null>(null);
	// info MCP JSON 拖拽预填文本
	const [mcpDropJson, setMcpDropJson] = useState<string | null>(null);
	// info 插件拖拽预填目录路径
	const [pluginDropDir, setPluginDropDir] = useState<string | null>(null);
	// info 本地安装按钮触发信号（递增计数，子 tab 监听打开对应弹窗）
	const [localInstallSignal, setLocalInstallSignal] = useState(0);
	// info 页头搜索关键词（按 tab 隔离：技能/MCP 各自维护）
	const [keywords, setKeywords] = useState<Record<'skills' | 'mcp' | 'local', string>>({
		skills: 'popular',
		mcp: '@modelcontextprotocol',
		local: '',
	});
	// info dragleave 收敛定时器
	const dropTimerRef = useRef<number | null>(null);
	// info 类型不符提示消失定时器
	const hintTimerRef = useRef<number | null>(null);

	// info tab 切换时清空残留提示
	useEffect(() => {
		setDropHint(null);
	}, [tab]);

	// info 卸载时清空定时器
	useEffect(
		() => () => {
			if (dropTimerRef.current) {
				window.clearTimeout(dropTimerRef.current);
			}
			if (hintTimerRef.current) {
				window.clearTimeout(hintTimerRef.current);
			}
		},
		[],
	);

	/** 「本地安装」按钮：按当前 tab 递增信号触发对应导入弹窗 */
	const handleLocalInstall = useCallback(() => {
		setLocalInstallSignal((v) => v + 1);
	}, []);

	/** 「管理」按钮跳生态页对应 tab */
	const handleManage = useCallback(() => {
		if (tab === 'local') {
			return;
		}
		onManage(tab);
	}, [onManage, tab]);

	/** 页头搜索输入：同步到当前 tab 的关键词 */
	const handleKeywordChange = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const value = e.target.value;
			if (tab === 'plugins') {
				return;
			}
			setKeywords((prev) => ({ ...prev, [tab]: value }));
		},
		[tab],
	);

	/** 短暂提示类型不符后自动消失 */
	const showDropHint = useCallback(() => {
		setDropHint(t('market.drop.typeMismatch'));
		if (hintTimerRef.current) {
			window.clearTimeout(hintTimerRef.current);
		}
		hintTimerRef.current = window.setTimeout(() => {
			hintTimerRef.current = null;
			setDropHint(null);
		}, DROP_HINT_MS);
	}, [t]);

	/** dragenter：出现全页投放遮罩 */
	const handleDragEnter = useCallback((e: React.DragEvent) => {
		e.preventDefault();
		if (dropTimerRef.current) {
			window.clearTimeout(dropTimerRef.current);
			dropTimerRef.current = null;
		}
		setDropActive(true);
	}, []);

	/** dragleave：延迟收敛（规避子元素间抖动） */
	const handleDragLeave = useCallback((e: React.DragEvent) => {
		e.preventDefault();
		if (dropTimerRef.current) {
			window.clearTimeout(dropTimerRef.current);
		}
		dropTimerRef.current = window.setTimeout(() => {
			dropTimerRef.current = null;
			setDropActive(false);
		}, DRAG_LEAVE_RESET_MS);
	}, []);

	/** drop：按文件类型路由（zip→技能、目录→插件、.json→MCP），类型不符提示取消 */
	const handleDrop = useCallback(
		(e: React.DragEvent) => {
			e.preventDefault();
			if (dropTimerRef.current) {
				window.clearTimeout(dropTimerRef.current);
				dropTimerRef.current = null;
			}
			setDropActive(false);
			const file = e.dataTransfer?.files?.[0];
			if (!file) {
				return;
			}
			const name = file.name.toLowerCase();
			// info 平台壳 getPathForFile 提供真实绝对路径（浏览器环境为空）
			const path = window.yunaShell?.getPathForFile?.(file) ?? '';
			// info MCP tab：.json 文件读取文本进解析弹窗
			if (tab === 'mcp') {
				if (!name.endsWith('.json')) {
					showDropHint();
					return;
				}
				void file
					.text()
					.then((text) => setMcpDropJson(text))
					.catch(() => showDropHint());
				return;
			}
			// info 无真实路径无法路由本地安装
			if (!path) {
				showDropHint();
				return;
			}
			// info 技能 tab：zip 包走弹窗预填（目录 drops 命名通常无扩展名）
			if (tab === 'skills') {
				if (name.endsWith('.zip') || !name.includes('.')) {
					setSkillDropSource({ path, isZip: name.endsWith('.zip') });
					return;
				}
				showDropHint();
				return;
			}
			// info 插件 tab：仅接受目录（无扩展名判定）
			if (!name.includes('.')) {
				setPluginDropDir(path);
				return;
			}
			showDropHint();
		},
		[tab, showDropHint],
	);

	/** 翻译语种菜单项 */
	const translateMenuItems = useMemo<MenuProps['items']>(
		() => [
			{ key: 'zh-CN', label: t('market.translate.zh') },
			{ key: 'en', label: t('market.translate.en') },
			{ key: 'origin', label: t('market.translate.origin') },
		],
		[t],
	);

	/** 选择翻译语种 */
	const handleTranslateMenuClick = useCallback(
		({ key }: { key: string }) => {
			marketTranslate.setLocale(key as MarketTranslateLocale);
		},
		[marketTranslate],
	);

	/** 关闭技能导入预填 */
	const clearSkillDrop = useCallback(() => setSkillDropSource(null), []);

	/** 关闭 MCP JSON 预填 */
	const clearMcpDrop = useCallback(() => setMcpDropJson(null), []);

	/** 关闭插件目录预填 */
	const clearPluginDrop = useCallback(() => setPluginDropDir(null), []);

	return (
		<MarketPanelRoot
			className="ref-settings-panel ref-settings-panel--market"
			onDragEnter={handleDragEnter}
			onDragOver={(e) => e.preventDefault()}
			onDragLeave={handleDragLeave}
			onDrop={handleDrop}
		>
			<div className="ref-market-header">
				<div className="ref-market-header-copy">
					<h1 className="ref-market-title">{t('settings.title.marketplace')}</h1>
					<p className="ref-market-subtitle">{t('market.lead')}</p>
				</div>
				{tab === 'local' ? null : (
					<div className="ref-market-header-actions">
						<button type="button" className="ref-market-header-btn" onClick={handleLocalInstall}>
							{t('market.localInstall')}
						</button>
						<button type="button" className="ref-market-header-btn" onClick={handleManage}>
							{t('market.manage')}
						</button>
						{tab === 'skills' ? (
							<Dropdown
								menu={{
									items: translateMenuItems,
									selectable: true,
									selectedKeys: [marketTranslate.locale],
									onClick: handleTranslateMenuClick,
								}}
								getPopupContainer={getYunaRootPopupContainer}
							>
								<button type="button" className="ref-market-header-btn">
									{t('market.translate.action')}
									{marketTranslate.translating ? '…' : ''}
								</button>
							</Dropdown>
						) : null}
					</div>
				)}
			</div>

			<div className="ref-market-tabbar">
				<div className="ref-market-tabs" role="tablist">
					{(['skills', 'mcp', 'plugins', 'local'] as const).map((id) => (
						<button
							key={id}
							type="button"
							role="tab"
							aria-selected={tab === id}
							className={`ref-market-tab ${tab === id ? 'is-active' : ''}`}
							onClick={() => setTab(id)}
						>
							{t(`market.tab.${id}`)}
						</button>
					))}
				</div>
				{/* info 页头搜索框（与 tab 同行）：技能/MCP tab 受控生效，插件 tab 隐藏 */}
				{tab === 'plugins' ? null : (
					<input
						type="text"
						className="ref-market-search"
						value={keywords[tab]}
						onChange={handleKeywordChange}
						placeholder={t(`market.searchPh.${tab}`)}
						spellCheck={false}
						aria-label={t(`market.searchPh.${tab}`)}
					/>
				)}
			</div>

			{dropHint ? <div className="ref-market-empty">{dropHint}</div> : null}

			<Suspense fallback={<div className="ref-market-empty">{t('common.loading')}</div>}>
			{tab === 'skills' ? (
				<MarketTranslateContext.Provider value={marketTranslate}>
					<MarketSkillsTab
						shell={shell}
						installedSlugs={inheritedSkillSlugs}
						onRefreshDiskSkills={onRefreshDiskSkills}
						onRefreshGlobalSkills={onRefreshGlobalSkills}
						keyword={keywords.skills}
						dropSource={skillDropSource}
						onClearDropSource={clearSkillDrop}
						localInstallSignal={localInstallSignal}
					/>
				</MarketTranslateContext.Provider>
			) : null}
			{tab === 'mcp' ? (
				<MarketMcpTab
					shell={shell}
					mcpServers={mcpServers}
					inheritedMcpServers={inheritedMcpServers}
					onChangeMcpServers={onChangeMcpServers}
					onRefreshStatuses={onRefreshMcpStatuses}
					onRefreshInheritedStatuses={onRefreshInheritedMcpStatuses}
					onRefreshInheritedServers={onRefreshInheritedMcpServers}
					keyword={keywords.mcp}
					dropJson={mcpDropJson}
					onClearDropJson={clearMcpDrop}
					localInstallSignal={localInstallSignal}
				/>
			) : null}
				{tab === 'plugins' ? (
					<MarketPluginsTab
						shell={shell}
						workspaceOpen={workspaceOpen}
						dropDir={pluginDropDir}
						onClearDropDir={clearPluginDrop}
						localInstallSignal={localInstallSignal}
					/>
				) : null}
				{tab === 'local' ? (
					<MarketLocalTab
						rules={localRules}
						commands={localCommands}
						keyword={keywords.local}
					/>
				) : null}
			</Suspense>

			{dropActive ? (
				<div className="ref-market-drop-overlay" aria-hidden>
					<div className="ref-market-drop-frame">
						<span className="ref-market-drop-title">{t('market.drop.overlay')}</span>
						<span className="ref-market-drop-hint">{t('market.drop.hint')}</span>
					</div>
				</div>
			) : null}
		</MarketPanelRoot>
	);
}
