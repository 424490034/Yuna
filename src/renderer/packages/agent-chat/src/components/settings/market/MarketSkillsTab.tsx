/**
 * MarketSkillsTab — 市场页技能 tab。
 * 数据链与网格展示均由 SkillMarketView 承载（三源搜索 + 安装 + 通用网格卡）；
 * 本组件负责本地安装编排：SkillImportDialog（拖拽预填 initialSource + 页头按钮触发）。
 */
import { useCallback, useEffect, useState } from 'react';
import { SkillMarketView } from '../SkillMarketView';
import { SkillImportDialog } from '../SkillImportDialog';
import type { MarketPanelTabBaseProps } from './marketTabTypes';

/** 组件入参 */
export interface MarketSkillsTabProps extends MarketPanelTabBaseProps {
	/** 宿主继承技能 slug 集合（已装判定） */
	installedSlugs: string[];
	/** 刷新磁盘技能 */
	onRefreshDiskSkills?: () => void;
	/** 市场安装后刷新继承技能 */
	onRefreshGlobalSkills?: () => void;
	/** 拖拽预填来源（父级 drop 路由） */
	dropSource: { path: string; isZip: boolean } | null;
	/** 清空拖拽预填 */
	onClearDropSource: () => void;
	/** 受控搜索关键词（页头搜索框） */
	keyword: string;
}

/** 技能 tab 组件 */
export function MarketSkillsTab({
	shell,
	installedSlugs,
	onRefreshDiskSkills,
	onRefreshGlobalSkills,
	dropSource,
	onClearDropSource,
	localInstallSignal,
	keyword,
}: MarketSkillsTabProps) {
	// info 导入弹窗显隐
	const [importOpen, setImportOpen] = useState(false);
	// info 拖拽预填来源（从父级 dropSource 消费转存）
	const [initialSource, setInitialSource] = useState<{ path: string; isZip: boolean } | null>(null);

	// info 父级 drop 路由：出现预填来源即打开弹窗并消费
	useEffect(() => {
		if (dropSource) {
			setInitialSource(dropSource);
			setImportOpen(true);
			onClearDropSource();
		}
	}, [dropSource, onClearDropSource]);

	// info 页头「本地安装」按钮信号：递增即打开弹窗（无预填）
	useEffect(() => {
		if (localInstallSignal > 0) {
			setInitialSource(null);
			setImportOpen(true);
		}
	}, [localInstallSignal]);

	/** 关闭导入弹窗并清空预填 */
	const closeImport = useCallback(() => {
		setImportOpen(false);
		setInitialSource(null);
	}, []);

	/** 安装成功：刷新磁盘 + 宿主继承列表 */
	const handleImported = useCallback(() => {
		onRefreshDiskSkills?.();
		onRefreshGlobalSkills?.();
	}, [onRefreshDiskSkills, onRefreshGlobalSkills]);

	return (
		<div>
			<SkillMarketView
				shell={shell}
				installedSlugs={installedSlugs}
				onInstalled={() => onRefreshGlobalSkills?.()}
				keyword={keyword}
			/>
			<SkillImportDialog
				open={importOpen}
				shell={shell}
				initialSource={initialSource}
				onClose={closeImport}
				onImported={handleImported}
			/>
		</div>
	);
}
