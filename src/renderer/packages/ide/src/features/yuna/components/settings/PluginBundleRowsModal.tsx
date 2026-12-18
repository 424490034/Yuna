/**
 * PluginBundleRowsModal — 插件 dsh.bundle.patch 行级开关弹窗
 *
 * 官方 override 行语义：展示 patch 子行并允许改写 disabled 布尔，
 * 写入即热重载生效（收集期剔除禁用行，无需重启进程）。
 */
import { useCallback } from 'react';

import { useI18n } from '../../i18n';
import { SettingsOverlayModal } from './SettingsOverlayShells';

/** 单个 bundle patch 行视图（与主进程 listPluginBundleRowViews 同形） */
export interface PluginBundleRowRow {
	/** 行 id */
	id: string;
	/** 模块地址（裸名/相对路径） */
	name: string;
	/** 模块是否可解析（不可解析行挂载期跳过） */
	moduleResolved: boolean;
	/** 模块是否落在插件目录内 */
	insidePluginRoot: boolean;
	/** 模块是否在允许挂载边界内（插件根内或宿主 node_modules 内，缺省回落 insidePluginRoot） */
	moduleAllowed?: boolean;
	/** 当前布尔终值（表达式行恒 false） */
	disabled: boolean;
	/** disabled 声明形态 */
	disabledKind: 'unset' | 'boolean' | 'expression';
}

/** 行级开关弹窗属性 */
export interface PluginBundleRowsModalProps {
	/** 是否打开 */
	open: boolean;
	/** 插件名（标题回显） */
	pluginName: string;
	/** 行视图列表 */
	rows: PluginBundleRowRow[];
	/** 写入中的行 id */
	busyRowId: string | null;
	/** 改写行级开关 */
	onToggle: (rowId: string, disabled: boolean) => void;
	/** 关闭 */
	onClose: () => void;
}

/** 行级开关弹窗 */
export function PluginBundleRowsModal({
	open,
	pluginName,
	rows,
	busyRowId,
	onToggle,
	onClose,
}: PluginBundleRowsModalProps) {
	const { t } = useI18n();

	/** 行开关是否可写：表达式行归 Loader 求值、不可解析或越界行不参与挂载；任一行写入中时全部锁定 */
	const toggleable = useCallback(
		(row: PluginBundleRowRow): boolean =>
			row.disabledKind !== 'expression' && row.moduleResolved && (row.moduleAllowed ?? row.insidePluginRoot),
		[],
	);

	return (
		<SettingsOverlayModal
			open={open}
			title={`${t('settings.plugins.bundleRowsTitle')} — ${pluginName}`}
			zIndex={12000}
			onClose={onClose}
			// info 仅展示列表：footer 留空，经右上角关闭
			footer={null}
		>
			<p className="ref-settings-agent-card-desc">{t('settings.plugins.bundleRowsDesc')}</p>
			{rows.length === 0 ? (
				<p className="ref-settings-proxy-hint">{t('settings.plugins.bundleRowsEmpty')}</p>
			) : (
				<div className="ref-settings-plugins-bundle-rows">
					{rows.map((row) => (
						<div key={row.id} className="ref-settings-plugins-bundle-row">
							<div className="ref-settings-plugins-bundle-row-info">
								<span className="ref-settings-plugins-badge">{row.id}</span>
								<span className="ref-settings-plugins-path-block">{row.name}</span>
								{row.disabledKind === 'expression' ? (
									<span className="ref-settings-plugins-badge">{t('settings.plugins.bundleRowExpression')}</span>
								) : null}
								{!row.moduleResolved || !(row.moduleAllowed ?? row.insidePluginRoot) ? (
									<span className="ref-settings-plugins-badge">{t('settings.plugins.bundleRowUnresolved')}</span>
								) : null}
							</div>
							<button
								type="button"
								className="ref-settings-plugins-marketplace-action-btn"
								onClick={() => onToggle(row.id, !row.disabled)}
								disabled={!toggleable(row) || busyRowId !== null}
								title={row.disabled ? t('settings.plugins.enable') : t('settings.plugins.disable')}
							>
								<span>{row.disabled ? t('settings.plugins.enable') : t('settings.plugins.disable')}</span>
							</button>
						</div>
					))}
				</div>
			)}
		</SettingsOverlayModal>
	);
}
