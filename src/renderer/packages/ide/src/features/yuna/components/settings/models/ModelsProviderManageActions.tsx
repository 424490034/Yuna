/**
 * 平台提供商管理操作行：设默认 / 编辑账户 / 删除。
 */

import { useI18n } from '../../../i18n';

/** 平台提供商管理操作行入参 */
export interface ModelsProviderManageActionsProps {
	/** 平台账户 key */
	accountKey: string;
	/** 是否为当前平台默认账户 */
	isDefault: boolean;
	/** 设为平台默认账户 */
	onSetDefault: (accountKey: string) => void;
	/** 编辑平台账户 */
	onEdit: (accountKey: string) => void;
	/** 请求删除平台账户（含确认） */
	onDelete: () => void;
}

/**
 * 平台提供商管理操作行
 */
export function ModelsProviderManageActions(props: ModelsProviderManageActionsProps) {
	const { accountKey, isDefault, onSetDefault, onEdit, onDelete } = props;
	const { t } = useI18n();

	return (
		<div className="ref-settings-ocp-actions ref-settings-ocp-row-manage">
			{isDefault ? (
				<span className="ref-settings-default-pill">{t('settings.openclawDefaultBadge')}</span>
			) : (
				<button
					type="button"
					className="ref-settings-add-model ref-settings-add-model--small"
					onClick={() => onSetDefault(accountKey)}
				>
					{t('settings.openclawDefaultBtn')}
				</button>
			)}
			<button
				type="button"
				className="ref-settings-add-model ref-settings-add-model--small"
				onClick={() => onEdit(accountKey)}
			>
				{t('settings.openclawEditBtn')}
			</button>
			<button type="button" className="ref-settings-remove-model" onClick={onDelete}>
				{t('settings.removeProvider')}
			</button>
		</div>
	);
}
