/**
 * MarketMcpTab — 市场页 MCP tab。
 * 复用 McpMarketView 数据链（npm 搜索 + 安装），展示层已接通用网格卡；
 * 本地安装通道：McpJsonImportDialog（多格式解析 → 勾选 → 写入 IDE MCP 配置）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { McpServerConfig } from '../../../types/mcpTypes';
import { McpMarketView } from '../McpMarketView';
import { McpJsonImportDialog } from './McpJsonImportDialog';
import type { MarketPanelTabBaseProps } from './marketTabTypes';

/** 组件入参 */
export interface MarketMcpTabProps extends MarketPanelTabBaseProps {
	/** IDE 专属 MCP server 列表 */
	mcpServers: McpServerConfig[];
	/** 宿主继承 MCP server 列表（市场已装判定） */
	inheritedMcpServers: McpServerConfig[];
	/** 写回 IDE MCP server 列表 */
	onChangeMcpServers: (servers: McpServerConfig[]) => void;
	/** 刷新 IDE MCP 状态 */
	onRefreshStatuses: () => void;
	/** 刷新宿主继承 MCP 状态 */
	onRefreshInheritedStatuses: () => void;
	/** MCP 安装后刷新继承 server 列表 */
	onRefreshInheritedServers?: () => void | Promise<void>;
	/** 拖拽预填 JSON 文本（父级 drop 路由） */
	dropJson: string | null;
	/** 清空拖拽预填 */
	onClearDropJson: () => void;
	/** 受控搜索关键词（页头搜索框） */
	keyword: string;
}

/** MCP tab 组件 */
export function MarketMcpTab({
	shell,
	mcpServers,
	inheritedMcpServers,
	onChangeMcpServers,
	onRefreshStatuses,
	onRefreshInheritedStatuses,
	onRefreshInheritedServers,
	dropJson,
	onClearDropJson,
	localInstallSignal,
	keyword,
}: MarketMcpTabProps) {
	// info JSON 导入弹窗显隐
	const [importOpen, setImportOpen] = useState(false);
	// info 拖拽预填文本（消费 dropJson 后转存，避免父级状态残留）
	const [initialText, setInitialText] = useState<string | null>(null);

	// info 市场已装判定：现有 server name 集合（IDE 专属 + 宿主继承）
	const installedNames = useMemo(
		() => [...mcpServers, ...inheritedMcpServers].map((s) => s.name).filter((n) => n.length > 0),
		[mcpServers, inheritedMcpServers],
	);

	// info 父级 drop 路由：出现预填文本即打开弹窗并消费
	useEffect(() => {
		if (dropJson) {
			setInitialText(dropJson);
			setImportOpen(true);
			onClearDropJson();
		}
	}, [dropJson, onClearDropJson]);

	// info 页头「本地安装」按钮信号：递增即打开弹窗（无预填）
	useEffect(() => {
		if (localInstallSignal > 0) {
			setInitialText(null);
			setImportOpen(true);
		}
	}, [localInstallSignal]);

	/** 关闭导入弹窗并清空预填 */
	const closeImport = useCallback(() => {
		setImportOpen(false);
		setInitialText(null);
	}, []);

	/** 确认导入：写回 IDE MCP 配置并刷新双状态源 */
	const handleImport = useCallback(
		(servers: McpServerConfig[]) => {
			onChangeMcpServers(servers);
			onRefreshStatuses();
			onRefreshInheritedStatuses();
		},
		[onChangeMcpServers, onRefreshStatuses, onRefreshInheritedStatuses],
	);

	return (
		<div>
			<McpMarketView
				shell={shell}
				installedNames={installedNames}
				onInstalled={() => {
					void onRefreshInheritedServers?.();
				}}
				keyword={keyword}
			/>
			<McpJsonImportDialog
				open={importOpen}
				shell={shell}
				initialText={initialText}
				existingServers={mcpServers}
				onImport={handleImport}
				onClose={closeImport}
			/>
		</div>
	);
}
