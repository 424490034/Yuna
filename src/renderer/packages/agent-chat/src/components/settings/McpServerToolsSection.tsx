/**
 * MCP 工具列表与工具级开关（启用 / 自动批准）。
 * 展示运行时真实工具快照，承载自动批准持久化入口；内置/插件等只读 server 仅展示状态。
 */

import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import type { McpToolDef } from '../../types/mcpTypes';

/** 工具级开关补丁（仅包含本次变化的列表） */
export type McpToolTogglePatch = {
	/** 自动批准工具名列表 */
	autoApproveTools?: string[];
	/** 禁用工具名列表 */
	disabledTools?: string[];
};

/** 组件 Props */
export interface McpServerToolsSectionProps {
	/** server 工具列表（运行时真实快照） */
	tools: McpToolDef[];
	/** 当前自动批准工具名列表 */
	autoApproveTools: string[];
	/** 当前禁用工具名列表 */
	disabledTools: string[];
	/** 是否允许编辑工具开关（内置/插件为只读） */
	editable: boolean;
	/** 工具开关持久化回调，失败时抛出以触发回滚 */
	onToggleTools?: (patch: McpToolTogglePatch) => Promise<void>;
}

/** 单条工具待保存的开关标识（工具名:开关类型） */
type PendingToggle = string;

/** 工具开关的本地覆盖态（乐观更新与失败回滚用） */
type ToolsOverride = {
	/** 自动批准工具名列表 */
	autoApproveTools: string[];
	/** 禁用工具名列表 */
	disabledTools: string[];
};

/** 向列表追加去重值 */
function appendUnique(list: string[], value: string): string[] {
	return list.includes(value) ? list : [...list, value];
}

/** 展开/收起箭头图标 */
function ToolChevron({ expanded }: { expanded: boolean }) {
	return (
		<svg
			width="16"
			height="16"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			aria-hidden
		>
			{expanded ? <path d="M6 9l6 6 6-6" strokeLinecap="round" /> : <path d="M9 18l6-6-6-6" strokeLinecap="round" />}
		</svg>
	);
}

export function McpServerToolsSection({
	tools,
	autoApproveTools,
	disabledTools,
	editable,
	onToggleTools,
}: McpServerToolsSectionProps) {
	const { t } = useI18n();

	/** 工具列表展开态 */
	const [expanded, setExpanded] = useState(false);
	/** 保存中的开关标识（禁用该行全部开关，防止重复提交） */
	const [pending, setPending] = useState<PendingToggle | null>(null);
	/** 本地乐观覆盖态（成功后由宿主动态配置刷新清除） */
	const [override, setOverride] = useState<ToolsOverride | null>(null);
	/** 保存失败提示 */
	const [error, setError] = useState<string | null>(null);

	/** 当前展示的自动批准列表 */
	const currentAutoApprove = override?.autoApproveTools ?? autoApproveTools;
	/** 当前展示的禁用工具列表 */
	const currentDisabled = override?.disabledTools ?? disabledTools;

	// 宿主配置刷新后清除本地覆盖态，让开关回到真实持久化结果
	useEffect(() => {
		setOverride(null);
	}, [autoApproveTools, disabledTools]);

	/** 切换列表展开态 */
	const toggleExpanded = useCallback(() => {
		setExpanded((prev) => !prev);
	}, []);

	/** 提交单个工具的启用/自动批准开关 */
	const applyToggle = useCallback(
		async (toolName: string, kind: 'enabled' | 'autoApprove', nextChecked: boolean) => {
			if (!editable || !onToggleTools || pending) {
				return;
			}
			// 回滚基线：本次操作前的两个列表
			const prev: ToolsOverride = {
				autoApproveTools: currentAutoApprove,
				disabledTools: currentDisabled,
			};
			// 计算自动批准列表（自动批准 = 工具名进入 autoApproveTools 白名单）
			const nextAutoApprove =
				kind === 'autoApprove'
					? nextChecked
						? appendUnique(prev.autoApproveTools, toolName)
						: prev.autoApproveTools.filter((name) => name !== toolName)
					: prev.autoApproveTools;
			// 计算禁用列表（启用 = 工具名不在 disabledTools 中）
			const nextDisabled =
				kind === 'enabled'
					? nextChecked
						? prev.disabledTools.filter((name) => name !== toolName)
						: appendUnique(prev.disabledTools, toolName)
					: prev.disabledTools;
			// 仅提交本次变化的列表，避免覆盖宿主其他字段
			const patch: McpToolTogglePatch =
				kind === 'autoApprove'
					? { autoApproveTools: nextAutoApprove }
					: { disabledTools: nextDisabled };

			setError(null);
			setOverride({ autoApproveTools: nextAutoApprove, disabledTools: nextDisabled });
			setPending(`${toolName}:${kind}`);
			try {
				await onToggleTools(patch);
			} catch {
				// 失败回滚到操作前状态并提示
				setOverride(prev);
				setError(t('mcp.tool.toggleFailed'));
			} finally {
				setPending(null);
			}
		},
		[editable, onToggleTools, pending, currentAutoApprove, currentDisabled, t],
	);

	// 无工具时不渲染任何占位区块
	if (tools.length === 0) {
		return null;
	}

	return (
		<div className="ref-mcp-server-tools">
			<button type="button" className="ref-mcp-server-tools-expand" onClick={toggleExpanded} aria-expanded={expanded}>
				<ToolChevron expanded={expanded} />
				<span>{t('mcp.toolsCount', { count: tools.length })}</span>
			</button>
			{expanded ? (
				<ul className="ref-mcp-server-tools-list">
					{tools.map((tool) => {
						// 启用 = 未列入禁用列表
						const enabled = !currentDisabled.includes(tool.name);
						// 自动批准 = 已列入自动批准白名单
						const autoApprove = currentAutoApprove.includes(tool.name);
						// 是否存在保存中的开关（整行禁用防重复提交）
						const busy = pending !== null;
						return (
							<li key={tool.name} className="ref-mcp-server-tool-item">
								<div className="ref-mcp-server-tool-main">
									<div className="ref-mcp-server-tool-text">
										<span className="ref-mcp-server-tool-name">{tool.name}</span>
										{tool.description ? (
											<span className="ref-mcp-server-tool-desc">{tool.description}</span>
										) : null}
									</div>
									<div className="ref-mcp-tool-toggles">
										<label
											className="ref-mcp-tool-toggle"
											title={`${tool.name} ${t('mcp.tool.enable')}`}
										>
											<input
												type="checkbox"
												checked={enabled}
												disabled={!editable || busy}
												aria-label={`${tool.name} ${t('mcp.tool.enable')}`}
												onChange={(e) => void applyToggle(tool.name, 'enabled', e.target.checked)}
											/>
											<span>{t('mcp.tool.enable')}</span>
										</label>
										<label
											className="ref-mcp-tool-toggle"
											title={`${tool.name} ${t('mcp.tool.autoApprove')}`}
										>
											<input
												type="checkbox"
												checked={autoApprove}
												disabled={!editable || busy || !enabled}
												aria-label={`${tool.name} ${t('mcp.tool.autoApprove')}`}
												onChange={(e) => void applyToggle(tool.name, 'autoApprove', e.target.checked)}
											/>
											<span>{t('mcp.tool.autoApprove')}</span>
										</label>
									</div>
								</div>
							</li>
						);
					})}
				</ul>
			) : null}
			{error ? <p className="ref-mcp-tool-error">{error}</p> : null}
		</div>
	);
}
