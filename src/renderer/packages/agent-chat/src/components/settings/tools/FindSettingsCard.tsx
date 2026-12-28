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
import { SettingsOverlayDrawer } from '../SettingsOverlayShells';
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
	// info 编辑抽屉可见
	const [editOpen, setEditOpen] = useState(false);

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

	/** 启用状态摘要文案 */
	const enabledLabel = useMemo(() => {
		if (enabled === 'on') return t('settings.builtinTools.findOn');
		if (enabled === 'off') return t('settings.builtinTools.findOff');
		return t('settings.builtinTools.findAuto');
	}, [enabled, t]);

	/** 判官模型摘要文案（空值展示继承提示） */
	const judgeLabel = useMemo(() => {
		if (!judgeModel.trim()) return t('settings.builtinTools.findJudgeInherit');
		return modelOptions.find((option) => option.value === judgeModel)?.label ?? judgeModel;
	}, [judgeModel, modelOptions, t]);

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
			const result = (await shell.invoke('settings:set', {
				find: {
					enabled,
					// info 清空时显式写 null：JSON 丢弃 undefined 会让主进程浅合并保留旧判官/阈值
					judgeModel: judgeModel.trim() || null,
					hitThreshold: validThreshold ?? null,
				},
			})) as { ok?: boolean; error?: string } | undefined;
			if (result && result.ok === false) {
				throw new Error(result.error ?? 'settings-set-failed');
			}
			message.success(t('settings.builtinTools.findSaved'));
			await reload();
			setEditOpen(false);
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
				{/* info 摘要：启用状态 */}
				<div className="ref-settings-field">
					<span>{t('settings.builtinTools.findEnabled')}</span>
					<span>{enabledLabel}</span>
				</div>
				{/* info 摘要：判官模型 */}
				<div className="ref-settings-field">
					<span>{t('settings.builtinTools.findJudgeModel')}</span>
					<span>{judgeLabel}</span>
				</div>
				{/* info 编辑入口：打开配置抽屉 */}
				<Button
					size="small"
					className="ref-settings-inline-btn"
					aria-label={t('settings.builtinTools.edit')}
					disabled={loading}
					onClick={() => setEditOpen(true)}
				>
					{t('settings.builtinTools.edit')}
				</Button>
			</div>
			{/* info find 配置编辑抽屉：字段与原页内表单一致 */}
			<SettingsOverlayDrawer
				open={editOpen}
				title={t('settings.builtinTools.findCard')}
				width={480}
				onClose={() => setEditOpen(false)}
				footer={
					<div className="ref-builtin-tool-actions">
						<Button onClick={() => setEditOpen(false)} disabled={saving}>
							{t('common.cancel')}
						</Button>
						<Button type="primary" loading={saving} disabled={loading} onClick={save}>
							{saving ? t('settings.builtinTools.saving') : t('settings.builtinTools.findSave')}
						</Button>
					</div>
				}
			>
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
			</SettingsOverlayDrawer>
		</section>
	);
}
