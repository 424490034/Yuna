/**
 * 模型条目高级参数字段：温度模式 / 温度 / 最大输出 / 上下文窗口。
 */

import type { UserModelEntry } from '../../../utils/modelCatalog';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';

interface ModelsModelAdvancedFieldsProps {
	/** 目标模型条目 */
	entry: UserModelEntry;
	/** 当前温度模式（auto/custom） */
	temperatureMode: 'auto' | 'custom';
	/** 最大输出 tokens（含缺省回填） */
	maxOutputTokens: number;
	/** 模型条目补丁 */
	onPatchEntry: (id: string, patch: Partial<UserModelEntry>) => void;
}

/**
 * 模型条目高级参数字段
 */
export function ModelsModelAdvancedFields(props: ModelsModelAdvancedFieldsProps) {
	const { entry, temperatureMode, maxOutputTokens, onPatchEntry } = props;
	const { t } = useI18n();

	return (
		<div className="ref-settings-model-advanced-body">
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.temperatureMode')}</span>
				<VoidSelect
					ariaLabel={t('settings.temperatureMode')}
					value={temperatureMode}
					onChange={(value) => {
						if (value === 'custom') {
							onPatchEntry(entry.id, {
								temperatureMode: 'custom',
								...(entry.temperature == null ? { temperature: 1 } : {}),
							});
							return;
						}
						onPatchEntry(entry.id, { temperatureMode: 'auto' });
					}}
					options={[
						{ value: 'auto', label: t('settings.temperatureModeAuto') },
						{ value: 'custom', label: t('settings.temperatureModeCustom') },
					]}
				/>
				<p className="ref-settings-proxy-hint ref-settings-field-footnote">{t('settings.temperatureModeHint')}</p>
			</label>
			{temperatureMode === 'custom' ? (
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('settings.temperature')}</span>
					<input
						type="number"
						min={0}
						max={2}
						step={0.05}
						placeholder="1"
						value={entry.temperature ?? ''}
						onChange={(e) => {
							const raw = e.target.value.trim();
							if (raw === '') {
								onPatchEntry(entry.id, { temperature: undefined });
								return;
							}
							const v = Number.parseFloat(raw);
							onPatchEntry(entry.id, {
								temperature: Number.isNaN(v) ? undefined : Math.max(0, Math.min(2, v)),
							});
						}}
					/>
					<p className="ref-settings-proxy-hint ref-settings-field-footnote">{t('settings.temperatureCustomHint')}</p>
				</label>
			) : null}
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.maxOutputTokens')}</span>
				<input
					type="number"
					min={1}
					max={128000}
					value={maxOutputTokens}
					onChange={(e) => {
						const v = Number.parseInt(e.target.value, 10);
						onPatchEntry(entry.id, {
							maxOutputTokens: Number.isNaN(v) ? undefined : v,
						});
					}}
				/>
				<p className="ref-settings-proxy-hint ref-settings-field-footnote">{t('settings.maxOutputTokensHint')}</p>
			</label>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.contextWindowTokens')}</span>
				<input
					type="number"
					min={1024}
					max={2000000}
					placeholder="—"
					value={entry.contextWindowTokens ?? ''}
					onChange={(e) => {
						const raw = e.target.value.trim();
						if (raw === '') {
							onPatchEntry(entry.id, { contextWindowTokens: undefined });
							return;
						}
						const v = Number.parseInt(raw, 10);
						onPatchEntry(entry.id, {
							contextWindowTokens: Number.isNaN(v) ? undefined : v,
						});
					}}
				/>
				<p className="ref-settings-proxy-hint ref-settings-field-footnote">{t('settings.contextWindowTokensHint')}</p>
			</label>
		</div>
	);
}
