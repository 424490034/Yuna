/**
 * 「桌宠」宠物 AI 字段组：双模型选择 / 记忆轮数 / 配图与动作联动开关 / 三层人设默认提示词。
 *
 * 模型下拉数据源来自设置页模型域（提供商 + 模型条目）；选中项写入
 * settings.ai.whisperModel / chatModel（provider 运行时 key + 模型 id）。
 * 人设默认提示词为 pack 层文本，实例级覆盖在实例管理中单独维护。
 */

import { useCallback, useMemo } from 'react';
import type { ChangeEvent } from 'react';
import type { PetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import type { UserLlmProvider, UserModelEntry } from '../../../utils/modelCatalog';
import { useI18n } from '../../../i18n';
import {
	PetBlock,
	PetBlockTitle,
	PetBlockDesc,
	ToggleRow,
	ToggleTextCol,
	ToggleLabel,
	FieldHint,
	SliderRow,
	NumberInput,
	PriorityRow,
	SelectInput,
} from './generalPetSection.styles';

/** 模型下拉选项（显示名 + 值） */
type ModelOption = { value: string; label: string };

/** 宠物 AI 字段组入参 */
export interface GeneralPetAiFieldsProps {
	/** 当前设置快照（容器已保证非空） */
	settings: PetSettings;
	/** 是否存在在途保存请求 */
	saving: boolean;
	/** 字段补丁持久化（容器下发） */
	persistField: (patch: Partial<PetSettings>, fieldKey: string) => void;
	/** 提供商目录（模型下拉数据源） */
	modelProviders: UserLlmProvider[];
	/** 模型条目目录（模型下拉数据源） */
	modelEntries: UserModelEntry[];
}

/** 由条目构建下拉选项（值形如 provider::model，与 ai 配置两字段同口径） */
export const buildModelOptions = (
	providers: UserLlmProvider[],
	entries: UserModelEntry[],
): ModelOption[] => {
	/** 提供商 id → 显示名 */
	const providerNames = new Map(providers.map((item) => [item.id, item.displayName]));
	return entries.map((entry) => ({
		value: `${entry.providerId}::${entry.requestName}`,
		label: `${providerNames.get(entry.providerId) ?? entry.providerId} / ${entry.displayName}`,
	}));
};

/** 把 ai 双模型之一还原为下拉值（无配置返回空串） */
export const toModelValue = (ref: { provider: string; model: string }): string =>
	ref.provider && ref.model ? `${ref.provider}::${ref.model}` : '';

/**
 * 「桌宠」宠物 AI 字段组
 */
export function GeneralPetAiFields({
	settings,
	saving,
	persistField,
	modelProviders,
	modelEntries,
}: GeneralPetAiFieldsProps) {
	const { t } = useI18n();
	const ai = settings.ai;
	/** 型号下拉选项 */
	const options = useMemo(
		() => buildModelOptions(modelProviders, modelEntries),
		[modelProviders, modelEntries],
	);

	/** 写入指定模型槽（whisperModel / chatModel） */
	const handleModelChange = useCallback(
		(slot: 'whisperModel' | 'chatModel') => (event: ChangeEvent<HTMLSelectElement>) => {
			/** 选中值（provider::model；空=跟随默认） */
			const value = event.target.value;
			/** 拆分后的两字段 */
			const [provider, model] = value ? value.split('::') : ['', ''];
			persistField({ ai: { ...ai, [slot]: { provider, model } } }, `ai.${slot}`);
		},
		[ai, persistField],
	);

	/** 记忆轮数变更（0-200 夹取） */
	const handleMemoryRoundsChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const raw = Number(event.target.value);
			if (!Number.isFinite(raw)) {
				return;
			}
			const rounds = Math.min(200, Math.max(0, Math.round(raw)));
			persistField({ ai: { ...ai, chatMemoryRounds: rounds } }, 'ai.chatMemoryRounds');
		},
		[ai, persistField],
	);

	/** 配图上限变更（0-999 夹取；0=不限） */
	const handleImageLimitChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const raw = Number(event.target.value);
			if (!Number.isFinite(raw)) {
				return;
			}
			const limit = Math.min(999, Math.max(0, Math.round(raw)));
			persistField({ ai: { ...ai, chatImageLimit: limit } }, 'ai.chatImageLimit');
		},
		[ai, persistField],
	);

	/** AI 布尔开关变更 */
	const handleToggle = useCallback(
		(key: 'chatImageEnabled' | 'whisperImageEnabled' | 'chatAnimationEnabled') => () => {
			persistField({ ai: { ...ai, [key]: !ai[key] } }, `ai.${key}`);
		},
		[ai, persistField],
	);

	/** 渲染 AI 开关行 */
	const renderToggle = useCallback(
		(key: 'chatImageEnabled' | 'whisperImageEnabled' | 'chatAnimationEnabled', labelKey: string) => (
			<ToggleRow>
				<ToggleTextCol>
					<ToggleLabel>{t(labelKey)}</ToggleLabel>
					<FieldHint>{t(`${labelKey}Hint`)}</FieldHint>
				</ToggleTextCol>
				<button
					type="button"
					className={`ref-settings-toggle ${ai[key] ? 'is-on' : ''}`}
					role="switch"
					aria-checked={ai[key]}
					aria-label={t(labelKey)}
					disabled={saving}
					onClick={handleToggle(key)}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</ToggleRow>
		),
		[ai, saving, handleToggle, t],
	);

	return (
		<PetBlock>
			<PetBlockTitle>{t('settings.general.petAiGroup')}</PetBlockTitle>
			<PetBlockDesc>{t('settings.general.petAiGroupDesc')}</PetBlockDesc>

			<SliderRow>
				<ToggleLabel>{t('settings.general.petAiWhisperModel')}</ToggleLabel>
				<PriorityRow>
					{options.length === 0 ? (
						<FieldHint>{t('settings.general.petAiNoModels')}</FieldHint>
					) : (
						<SelectInput
							disabled={saving}
							value={toModelValue(ai.whisperModel)}
							aria-label={t('settings.general.petAiWhisperModel')}
							onChange={handleModelChange('whisperModel')}
						>
							<option value="">{t('settings.general.petAiModelFollow')}</option>
							{options.map((option) => (
								<option key={option.value} value={option.value}>
									{option.label}
								</option>
							))}
						</SelectInput>
					)}
				</PriorityRow>
			</SliderRow>

			<SliderRow>
				<ToggleLabel>{t('settings.general.petAiChatModel')}</ToggleLabel>
				<PriorityRow>
					{options.length === 0 ? (
						<FieldHint>{t('settings.general.petAiNoModels')}</FieldHint>
					) : (
						<SelectInput
							disabled={saving}
							value={toModelValue(ai.chatModel)}
							aria-label={t('settings.general.petAiChatModel')}
							onChange={handleModelChange('chatModel')}
						>
							<option value="">{t('settings.general.petAiModelFollow')}</option>
							{options.map((option) => (
								<option key={option.value} value={option.value}>
									{option.label}
								</option>
							))}
						</SelectInput>
					)}
				</PriorityRow>
			</SliderRow>

			<SliderRow>
				<ToggleLabel>{t('settings.general.petAiMemoryRounds')}</ToggleLabel>
				<NumberInput
					type="number"
					min={0}
					max={200}
					step={1}
					value={ai.chatMemoryRounds}
					aria-label={t('settings.general.petAiMemoryRounds')}
					disabled={saving}
					onChange={handleMemoryRoundsChange}
				/>
			</SliderRow>

			{renderToggle('chatImageEnabled', 'settings.general.petAiChatImage')}
			{renderToggle('whisperImageEnabled', 'settings.general.petAiWhisperImage')}
			{renderToggle('chatAnimationEnabled', 'settings.general.petAiChatAnimation')}

			<SliderRow>
				<ToggleLabel>{t('settings.general.petAiImageLimit')}</ToggleLabel>
				<NumberInput
					type="number"
					min={0}
					max={999}
					step={1}
					value={ai.chatImageLimit}
					aria-label={t('settings.general.petAiImageLimit')}
					disabled={saving || !ai.chatImageEnabled}
					onChange={handleImageLimitChange}
				/>
			</SliderRow>
			<FieldHint>{t('settings.general.petAiImageLimitHint')}</FieldHint>
		</PetBlock>
	);
}
