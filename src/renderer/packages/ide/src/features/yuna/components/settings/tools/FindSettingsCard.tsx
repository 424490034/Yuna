/**
 * FindSettingsCard — 工具设置页的 find（语义检索）配置卡
 *
 * 与网页搜索源卡片同处「工具」页：选择 off/on/auto 与判官模型。
 * 判官模型复用用户已配置的在线模型（glm / deepseek 等），空值表示
 * 依次回退 roleModels.judge、会话模型、默认模型。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, message } from 'antd';

import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';

/** 模型条目最小形状 */
interface FindModelEntry {
	id: string;
	displayName?: string;
	requestName?: string;
	providerId?: string;
}

/** find 设置形状 */
interface FindSettings {
	enabled: 'auto' | 'on' | 'off';
	judgeModel?: string;
	hitThreshold?: number;
}

/** 设置根快照（只取本卡需要的字段） */
interface FindSettingsRoot {
	find?: FindSettings;
	models?: { entries?: FindModelEntry[] };
	roleModels?: { judge?: string };
}

/** 默认 find 设置 */
const DEFAULT_FIND_SETTINGS: FindSettings = { enabled: 'auto' };

/** 从 settings:get 响应中解出设置根 */
function unwrapSettings(response: unknown): FindSettingsRoot {
	if (!response || typeof response !== 'object') {
		return {};
	}
	const record = response as Record<string, unknown>;
	const settings = record.settings;
	if (settings && typeof settings === 'object' && !Array.isArray(settings)) {
		return settings as FindSettingsRoot;
	}
	return record as FindSettingsRoot;
}

/** find 设置卡 */
export function FindSettingsCard() {
	const { t } = useI18n();
	const shell = window.yunaShell;
	const [root, setRoot] = useState<FindSettingsRoot>({});
	const [enabled, setEnabled] = useState<FindSettings['enabled']>(DEFAULT_FIND_SETTINGS.enabled);
	const [judgeModel, setJudgeModel] = useState('');
	const [hitThreshold, setHitThreshold] = useState('');
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);

	/** 读取设置并回填本卡状态 */
	const reload = useCallback(async () => {
		if (!shell) {
			setLoading(false);
			return;
		}
		try {
			const response = await shell.invoke('settings:get');
			const next = unwrapSettings(response);
			setRoot(next);
			setEnabled(next.find?.enabled ?? DEFAULT_FIND_SETTINGS.enabled);
			setJudgeModel(next.find?.judgeModel ?? '');
			setHitThreshold(
				typeof next.find?.hitThreshold === 'number' ? String(next.find.hitThreshold) : '',
			);
		} catch {
			// info 读取失败保持默认值，不阻断设置页
		} finally {
			setLoading(false);
		}
	}, [shell]);

	useEffect(() => {
		void reload();
	}, [reload]);

	/** 判官模型下拉项（空值 = 继承辅助 judge / 会话模型） */
	const modelOptions = useMemo(() => {
		const entries = root.models?.entries ?? [];
		return entries.map((entry) => ({
			value: entry.id,
			label: (entry.displayName ?? '').trim() || entry.requestName || entry.id,
		}));
	}, [root.models?.entries]);

	/** 保存 find 设置 */
	const save = useCallback(async () => {
		if (!shell) {
			return;
		}
		setSaving(true);
		try {
			// info 阈值留空表示沿用内置 0.2；非法值不写入
			const thresholdValue = Number(hitThreshold);
			const validThreshold =
				hitThreshold.trim() !== '' && Number.isFinite(thresholdValue) && thresholdValue > 0 && thresholdValue <= 1
					? Math.round(thresholdValue * 100) / 100
					: undefined;
			await shell.invoke('settings:set', {
				find: {
					enabled,
					...(judgeModel.trim() ? { judgeModel: judgeModel.trim() } : {}),
					...(validThreshold !== undefined ? { hitThreshold: validThreshold } : {}),
				},
			});
			message.success(t('settings.builtinTools.findSaved'));
			await reload();
		} catch {
			message.error(t('settings.builtinTools.findSaveFailed'));
		} finally {
			setSaving(false);
		}
	}, [enabled, hitThreshold, judgeModel, reload, shell, t]);

	return (
		<section className="ref-settings-section">
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-title">
					{t('settings.builtinTools.findCard')}
				</div>
				<p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
					{t('settings.builtinTools.findCardDesc')}
				</p>
				<div className="ref-settings-field">
					<span>{t('settings.builtinTools.findEnabled')}</span>
					<VoidSelect
						ariaLabel={t('settings.builtinTools.findEnabled')}
						value={enabled}
						onChange={(next) => setEnabled(next as FindSettings['enabled'])}
						options={[
							{ value: 'auto', label: t('settings.builtinTools.findAuto') },
							{ value: 'on', label: t('settings.builtinTools.findOn') },
							{ value: 'off', label: t('settings.builtinTools.findOff') },
						]}
					/>
				</div>
				<div className="ref-settings-field">
					<span>{t('settings.builtinTools.findHitThreshold')}</span>
					<input
						type="number"
						min={0.01}
						max={1}
						step={0.05}
						className="ref-settings-agent-number"
						aria-label={t('settings.builtinTools.findHitThreshold')}
						placeholder="0.20"
						value={hitThreshold}
						onChange={(event) => setHitThreshold(event.target.value)}
					/>
					<span className="ref-settings-field-hint">
						{t('settings.builtinTools.findHitThresholdHint')}
					</span>
				</div>
				<div className="ref-settings-field">
					<span>{t('settings.builtinTools.findJudgeModel')}</span>
					<VoidSelect
						ariaLabel={t('settings.builtinTools.findJudgeModel')}
						value={judgeModel}
						onChange={setJudgeModel}
						options={[
							{ value: '', label: t('settings.builtinTools.findJudgeInherit') },
							...modelOptions,
						]}
					/>
					<p className="ref-settings-field-hint">
						{t('settings.builtinTools.findCardDesc')}
					</p>
				</div>
				<Button loading={saving} disabled={loading} onClick={save}>
					{t('settings.builtinTools.findSave')}
				</Button>
			</div>
		</section>
	);
}
