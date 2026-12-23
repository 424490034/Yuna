/**
 * 桌宠独立设置面板：设置 / 素材包双 tab。
 *
 * 「设置」tab 复用桌宠区块（声音/行为字段组）；「素材包」tab 走素材包市场
 * （已装列表 + 市场卡片 + 下载中心安装，读写链 /ai/petDesktop/pack-market RPC）。
 */

import { useCallback, useMemo, useState } from 'react';
import { SettingsTabGroup, SettingsTabBody, type SettingsTabDefinition } from '../settingsTabGroup';
import { GeneralPetSection } from '../general/GeneralPetSection';
import { PetPackMarketTab } from './PetPackMarketTab';

/** 桌宠设置面板 tab id */
export type PetSettingsTabId = 'settings' | 'packs';

/** tab 定义（文案直接中文，走桌面端桌宠设置语境） */
const TABS: SettingsTabDefinition<PetSettingsTabId>[] = [
	{ id: 'settings', label: '设置' },
	{ id: 'packs', label: '素材包' },
];

/**
 * 桌宠设置面板
 */
export function PetSettingsPanel() {
	// info 当前激活 tab（默认设置）
	const [tab, setTab] = useState<PetSettingsTabId>('settings');
	/** tab 切换回调（引用稳定） */
	const handleTabChange = useCallback((id: PetSettingsTabId) => {
		setTab(id);
	}, []);
	/** 内容区渲染函数（惰性挂载语义由 SettingsTabBody 承担） */
	const renderSettings = useMemo(() => <GeneralPetSection shell={null} />, []);
	return (
		<>
			<SettingsTabGroup tabs={TABS} active={tab} onChange={handleTabChange} ariaLabel="桌宠设置分区" />
			<SettingsTabBody hidden={tab !== 'settings'}>
				{renderSettings}
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'packs'}>
				<PetPackMarketTab />
			</SettingsTabBody>
		</>
	);
}
