/**
 * SettingsExtensionConfigurationCard — 已装扩展 `contributes.configuration` 的展示与修改（P6-2）。
 *
 * 归口位置：语言服务设置面板（与「扩展」设置区块同页），与 proposal 决策 8 一致。
 * 数据流：主进程汇总各已启用扩展的配置声明与已保存值 → 面板渲染控件 → 修改落盘
 * （`editor.extensions.configuration`）并投影到 vscode 用户配置，扩展侧 `getConfiguration()` 读到新值。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import * as S from './SettingsLanguageServersPanel.styles';
import {
	getExtensionConfiguration,
	listConfigurationContributions,
	setExtensionConfigurationValue,
} from '../../extensions/extensionsClient';
import type { ExtConfigurationContribution, ExtConfigurationValues } from '../../extensions/extensionsClient';
import { applyExtensionConfigurationToHost } from '../../extensions/extConfigurationRuntime';
import {
	configurationFieldOf,
	readConfigurationDefault,
	readConfigurationTitle,
} from '../../extensions/extConfigurationFields';
import type { ExtConfigurationField } from '../../extensions/extConfigurationFields';

/** 把错误转成可展示文案 */
function errorTextOf(error: unknown): string {
	return error instanceof Error && error.message ? error.message : String(error);
}

/** 单条配置项的当前值（已保存值优先，其次声明默认值，最后按控件种类给空值） */
function currentValueOf(
	saved: boolean | string | number | undefined,
	field: ExtConfigurationField,
	fallback: boolean | string | number | undefined
): boolean | string | number {
	if (saved !== undefined) {
		return saved;
	}
	if (fallback !== undefined) {
		return fallback;
	}
	if (field.kind === 'boolean') {
		return false;
	}
	if (field.kind === 'number') {
		return 0;
	}
	return '';
}

/** 扩展配置归口区块 */
export function SettingsExtensionConfigurationCard() {
	const { t } = useI18n();
	const [contributions, setContributions] = useState<ExtConfigurationContribution[]>([]);
	const [values, setValues] = useState<ExtConfigurationValues>({});
	const [loading, setLoading] = useState(true);
	const [busyKey, setBusyKey] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);

	/** 拉取配置声明与已保存值（失败保留上次结果并提示） */
	const refresh = useCallback(async () => {
		setLoading(true);
		try {
			const [nextContributions, nextValues] = await Promise.all([
				listConfigurationContributions(),
				getExtensionConfiguration(),
			]);
			setContributions(nextContributions);
			setValues(nextValues);
			setError(null);
		} catch (err) {
			setError(errorTextOf(err));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	/** 写入单条配置：落盘 → 回读全量 → 投影到宿主用户配置 */
	const commit = useCallback(
		async (extensionId: string, key: string, value: boolean | string | number) => {
			setBusyKey(`${extensionId}:${key}`);
			setError(null);
			try {
				await setExtensionConfigurationValue(extensionId, key, value);
				const nextValues = await getExtensionConfiguration();
				setValues(nextValues);
				await applyExtensionConfigurationToHost(nextValues);
			} catch (err) {
				setError(errorTextOf(err));
			} finally {
				setBusyKey(null);
			}
		},
		[]
	);

	/** 无扩展声明配置时不渲染区块（避免设置页出现空壳卡片） */
	const hasAny = useMemo(() => contributions.length > 0, [contributions]);
	if (!loading && !hasAny && !error) {
		return null;
	}

	return (
		<S.Card data-testid="settings-extension-configuration-card">
			<S.CardHead>
				<S.Title>{t('extensions.configuration.title')}</S.Title>
				<S.Muted>{t('extensions.configuration.hint')}</S.Muted>
			</S.CardHead>
			{error ? <S.ErrorText>{error}</S.ErrorText> : null}
			{loading && contributions.length === 0 ? (
				<S.Muted>{t('extensions.loading')}</S.Muted>
			) : (
				contributions.map((contribution) => (
					<div key={contribution.extensionId} className="ref-extensions-config-group">
						<S.Meta>{contribution.title}</S.Meta>
						{Object.entries(contribution.properties).map(([key, schema]) => {
							const field = configurationFieldOf(schema);
							const current = currentValueOf(
								values[contribution.extensionId]?.[key],
								field,
								readConfigurationDefault(schema)
							);
							const label = readConfigurationTitle(schema, key);
							const busy = busyKey === `${contribution.extensionId}:${key}`;
							const disabled = busy || field.kind === 'unsupported';
							return (
								<S.SwitchRow key={key} className="ref-extensions-config-row">
									{field.kind === 'boolean' ? (
										<input
											type="checkbox"
											aria-label={label}
											checked={current === true}
											disabled={disabled}
											onChange={(event) =>
												void commit(contribution.extensionId, key, event.target.checked)
											}
										/>
									) : field.kind === 'enum' ? (
										<select
											aria-label={label}
											value={String(current)}
											disabled={disabled}
											onChange={(event) => void commit(contribution.extensionId, key, event.target.value)}
										>
											{field.options.map((option) => (
												<option key={option.value} value={option.value}>
													{option.label}
												</option>
											))}
										</select>
									) : field.kind === 'number' ? (
										<input
											type="number"
											aria-label={label}
											value={String(current)}
											disabled={disabled}
											onChange={(event) =>
												void commit(contribution.extensionId, key, Number(event.target.value) || 0)
											}
										/>
									) : field.kind === 'string' ? (
										<input
											type="text"
											aria-label={label}
											value={String(current)}
											disabled={disabled}
											onChange={(event) => void commit(contribution.extensionId, key, event.target.value)}
										/>
									) : (
										<span className="ref-extensions-config-unsupported">
											{t('extensions.configuration.unsupported')}
										</span>
									)}
									<span className="ref-extensions-config-label">{label}</span>
									<S.SwitchHint>{key}</S.SwitchHint>
								</S.SwitchRow>
							);
						})}
					</div>
				))
			)}
		</S.Card>
	);
}
