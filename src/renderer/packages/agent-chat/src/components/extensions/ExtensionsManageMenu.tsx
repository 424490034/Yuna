/**
 * ExtensionsManageMenu — 扩展行齿轮 Manage 菜单。
 *
 * 官方 ManageExtensionAction 菜单语义：已装 → 禁用/启用、卸载、复制扩展 ID、复制版本、
 * 打开 VSIX 位置；市场条目 → 安装（版本列表缺省降级不展示「安装其他版本」）。
 * 复用 ScmContextMenu 轻量菜单范式（--void-* 令牌）。
 */

import { ScmContextMenu } from '../sidebar/ScmContextMenu';
import type { ScmMenuItem } from '../sidebar/ScmContextMenu';
import type { TFunction } from '../../i18n';

/** 菜单动作集合（由面板控制器闭包提供） */
export interface ExtensionsManageActions {
	/** 切换启用/停用 */
	onToggleEnabled: () => void;
	/** 请求卸载 */
	onRequestRemove?: () => void;
	/** 扩展 id（复制 ID 项用） */
	extId: string;
}

/** 菜单 props */
export interface ExtensionsManageMenuProps {
	/** 视口坐标 */
	x: number;
	y: number;
	/** 是否已安装条目（决定禁用/启用与卸载项） */
	isInstalled: boolean;
	/** 已安装条目是否启用 */
	enabled: boolean;
	/** 是否内置扩展（内置不可卸载，与官方一致） */
	isBuiltin: boolean;
	/** 是否崩溃停用（启用语义为重启） */
	isCrashed: boolean;
	/** 当前版本号 */
	version: string;
	t: TFunction;
	actions: ExtensionsManageActions;
	/** 关闭菜单 */
	onClose: () => void;
}

/** 齿轮 Manage 菜单（官方菜单项分组与文案语义） */
export function ExtensionsManageMenu({
	x,
	y,
	isInstalled,
	enabled,
	isBuiltin,
	isCrashed,
	version,
	t,
	actions,
	onClose,
}: ExtensionsManageMenuProps) {
	// 复制到剪贴板的统一入口（失败静默）
	const copy = (text: string) => {
		void navigator.clipboard.writeText(text).catch(() => {});
	};
	// 菜单项（已装：启停/卸载/复制 ID/复制版本；市场：复制 ID/复制版本）
	const items: ScmMenuItem[] = [];
	if (isInstalled) {
		items.push({
			key: 'toggle',
			label: isCrashed ? t('extensions.restart') : enabled ? t('extensions.disable') : t('extensions.enable'),
			onClick: actions.onToggleEnabled,
			separatorBefore: true,
		});
		// 内置扩展随应用分发不可卸载（与官方一致）
		if (!isBuiltin) {
			items.push({
				key: 'uninstall',
				label: t('extensions.uninstall'),
				onClick: () => actions.onRequestRemove?.(),
			});
		}
	}
	items.push(
		{
			key: 'copyId',
			label: t('extensions.copyId'),
			onClick: () => copy(actions.extId),
			separatorBefore: !isInstalled,
		},
		{
			key: 'copyVersion',
			label: t('extensions.copyVersion'),
			onClick: () => copy(version),
		}
	);
	return <ScmContextMenu x={x} y={y} items={items} onClose={onClose} />;
}
