import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';

/** 自动更新设置字段 */
export type AutoUpdateSettingField = 'enabled' | 'allowDifferential';

/** 自动更新设置读写状态 */
export interface AutoUpdateSettingsState {
	/** 是否启用启动自动检查 */
	enabled: boolean;
	/** 是否允许差分下载 */
	allowDifferential: boolean;
	/** 正在保存的字段（null 表示无在途保存） */
	savingField: AutoUpdateSettingField | null;
	/** 保存失败提示 */
	saveError: string;
	/** 切换启用开关 */
	toggleEnabled: () => void;
	/** 切换差分开关 */
	toggleDifferential: () => void;
}

/** 本面板相关的设置快照形状 */
type AutoUpdateSettingsSnapshot = {
	autoUpdate?: {
		enabled?: boolean;
		allowDifferential?: boolean;
	};
	ok?: boolean;
	error?: string;
};

/** 自动更新设置读写 Hook：加载已保存设置，保存单字段补丁并在失败时回滚 */
export function useAutoUpdateSettings(
	shell: NonNullable<Window['yunaShell']> | null,
): AutoUpdateSettingsState {
	const { t } = useI18n();
	const [enabled, setEnabled] = useState(true);
	const [allowDifferential, setAllowDifferential] = useState(true);
	const [savingField, setSavingField] = useState<AutoUpdateSettingField | null>(null);
	const [saveError, setSaveError] = useState('');
	/** 保存互斥标记（避免连点造成设置写入竞态） */
	const savingRef = useRef(false);

	/** 加载已保存的自动更新设置 */
	useEffect(() => {
		if (!shell) return;
		shell
			.invoke('settings:get')
			.then((raw) => {
				const snapshot = raw as AutoUpdateSettingsSnapshot | null;
				if (!snapshot || typeof snapshot !== 'object' || snapshot.ok === false) return;
				setEnabled(snapshot.autoUpdate?.enabled !== false);
				setAllowDifferential(snapshot.autoUpdate?.allowDifferential !== false);
			})
			.catch(() => {
				/* 读取失败保持默认值，下次保存会重新写入 */
			});
	}, [shell]);

	/** 保存单个字段（先乐观更新，失败回滚并提示） */
	const saveField = useCallback(
		async (field: AutoUpdateSettingField, value: boolean) => {
			if (!shell || savingRef.current) return;
			savingRef.current = true;
			setSavingField(field);
			setSaveError('');
			if (field === 'enabled') setEnabled(value);
			else setAllowDifferential(value);
			try {
				const result = (await shell.invoke('settings:set', {
					autoUpdate: { [field]: value },
				})) as { ok?: boolean; error?: string } | null;
				if (result && result.ok === false) {
					throw new Error(result.error ?? '');
				}
			} catch {
				if (field === 'enabled') setEnabled(!value);
				else setAllowDifferential(!value);
				setSaveError(t('settings.autoUpdate.saveFailed'));
			} finally {
				savingRef.current = false;
				setSavingField(null);
			}
		},
		[shell, t],
	);

	/** 切换启用开关 */
	const toggleEnabled = useCallback(() => {
		if (savingRef.current) return;
		void saveField('enabled', !enabled);
	}, [enabled, saveField]);

	/** 切换差分开关 */
	const toggleDifferential = useCallback(() => {
		if (savingRef.current) return;
		void saveField('allowDifferential', !allowDifferential);
	}, [allowDifferential, saveField]);

	return {
		enabled,
		allowDifferential,
		savingField,
		saveError,
		toggleEnabled,
		toggleDifferential,
	};
}
