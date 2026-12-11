/**
 * SettingsAgentItemDrawer — 智能体规则 / 子代理 / 命令条目的统一编辑抽屉。
 * 规则与命令走 agent 域即时落盘（编辑时字段变更立即回写），新增条目在抽屉内暂存草稿，
 * 确认后才写入列表，避免取消时留下占位脏条目。
 */
import { useMemo } from 'react';
import type {
	AgentCommand,
	AgentItemOrigin,
	AgentMemoryScope,
	AgentRule,
	AgentSubagent,
} from '../../types/agentSettingsTypes';
import { useI18n } from '../../i18n';
import {
	TEAM_PRESET_LIBRARY,
	type TeamPresetExpertTemplate,
} from '../../utils/teamPresetCatalog';
import { VoidSelect } from '../common/VoidSelect';
import { SettingsOverlayDrawer } from './SettingsOverlayShells';

/** 条目编辑状态（kind 区分条目类型，mode 区分新增/编辑） */
export type AgentItemEditorState =
	| { kind: 'rule'; mode: 'create' | 'edit'; draft: AgentRule }
	| { kind: 'subagent'; mode: 'create' | 'edit'; draft: AgentSubagent }
	| { kind: 'command'; mode: 'create' | 'edit'; draft: AgentCommand };

/** 抽屉入参 */
export interface AgentItemEditorDrawerProps {
	/** 当前编辑状态（null 表示关闭） */
	state: AgentItemEditorState | null;
	/** 是否已打开工作区（项目级来源可选） */
	workspaceOpen: boolean;
	/** 子代理记忆范围选项 */
	memoryOptions: Array<{ value: AgentMemoryScope | 'none'; label: string }>;
	/** 草稿变更 */
	onDraftChange: (next: AgentItemEditorState) => void;
	/** 新增条目确认提交 */
	onSubmit: () => void;
	/** 关闭抽屉 */
	onClose: () => void;
}

/** 抽屉标题键映射 */
const TITLE_KEYS = {
	rule: 'agentSettings.rulesTitle',
	subagent: 'agentSettings.subagentsTitle',
	command: 'agentSettings.cmdTitle',
} as const;

/**
 * 智能体条目编辑抽屉
 */
export function SettingsAgentItemDrawer({
	state,
	workspaceOpen,
	memoryOptions,
	onDraftChange,
	onSubmit,
	onClose,
}: AgentItemEditorDrawerProps) {
	const { t } = useI18n();

	if (!state) {
		return null;
	}

	// info 提升为非空常量，保证闭包内类型收窄稳定
	const current = state;
	const isCreate = current.mode === 'create';
	const title = `${t(TITLE_KEYS[state.kind])} · ${isCreate ? t('agentSettings.new') : t('common.edit')}`;

	/** 来源选项（项目级需已打开工作区） */
	const originOptions: Array<{ value: AgentItemOrigin; label: string; disabled?: boolean }> = [
		{ value: 'user', label: t('agentSettings.originUser') },
		{ value: 'project', label: t('agentSettings.originProject'), disabled: !workspaceOpen },
	];

	/** 规则草稿局部补丁 */
	const patchRule = (patch: Partial<AgentRule>) => {
		if (current.kind !== 'rule') return;
		onDraftChange({ ...current, draft: { ...current.draft, ...patch } });
	};

	/** 子代理草稿局部补丁 */
	const patchSubagent = (patch: Partial<AgentSubagent>) => {
		if (current.kind !== 'subagent') return;
		onDraftChange({ ...current, draft: { ...current.draft, ...patch } });
	};

	/** 命令草稿局部补丁 */
	const patchCommand = (patch: Partial<AgentCommand>) => {
		if (current.kind !== 'command') return;
		onDraftChange({ ...current, draft: { ...current.draft, ...patch } });
	};

	// info 内置专家团模板目录（三套预设的全部专家，按「预设名 / 专家名」平铺；仅新建子代理时提供快捷填充）
	const subagentTemplateOptions = useMemo(() => {
		if (current.kind !== 'subagent' || current.mode !== 'create') {
			return [];
		}
		const options: Array<{ value: string; label: string }> = [];
		for (const preset of TEAM_PRESET_LIBRARY) {
			for (const expert of preset.experts) {
				options.push({
					value: `${preset.id}:${expert.id}`,
					label: `${t(preset.titleKey)} · ${expert.name}`,
				});
			}
		}
		return options;
	}, [current, t]);

	/** 选中专家团模板：回填名称/描述/指示正文（均可继续手动改） */
	const applySubagentTemplate = (value: string) => {
		if (current.kind !== 'subagent' || !value) return;
		const [presetId, expertId] = value.split(':');
		const preset = TEAM_PRESET_LIBRARY.find((p) => p.id === presetId);
		const expert: TeamPresetExpertTemplate | undefined = preset?.experts.find((e) => e.id === expertId);
		if (!preset || !expert) return;
		// info 名称仍为默认占位时才用模板名替换，用户已命名则保留
		const isPlaceholderName = !current.draft.name.trim() || current.draft.name === '新 Subagent';
		onDraftChange({
			...current,
			draft: {
				...current.draft,
				name: isPlaceholderName ? expert.name : current.draft.name,
				description: expert.summary,
				instructions: expert.systemPrompt,
			},
		});
	};

	return (
		<SettingsOverlayDrawer open title={title} width={520} onClose={onClose}>
			{state.kind === 'rule' ? (
				<>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.ruleNameAria')}</span>
						<input
							value={state.draft.name}
							onChange={(event) => patchRule({ name: event.target.value })}
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.itemScopeStorage')}</span>
						<VoidSelect
							value={state.draft.origin ?? 'user'}
							onChange={(value) => patchRule({ origin: value as AgentItemOrigin })}
							options={originOptions}
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.scope')}</span>
						<VoidSelect
							value={state.draft.scope}
							onChange={(value) => patchRule({ scope: value as AgentRule['scope'] })}
							options={[
								{ value: 'always', label: t('agentSettings.scopeAlways') },
								{ value: 'glob', label: t('agentSettings.scopeGlob') },
								{ value: 'manual', label: t('agentSettings.scopeManual') },
							]}
						/>
					</label>
					{state.draft.scope === 'glob' ? (
						<label className="ref-settings-field ref-settings-field--compact">
							<span>{t('agentSettings.globPattern')}</span>
							<input
								value={state.draft.globPattern ?? ''}
								onChange={(event) => patchRule({ globPattern: event.target.value })}
								placeholder="**/*.tsx"
							/>
						</label>
					) : null}
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.ruleBody')}</span>
						<textarea
							rows={8}
							value={state.draft.content}
							onChange={(event) => patchRule({ content: event.target.value })}
							placeholder={t('agentSettings.ruleBodyPh')}
						/>
					</label>
				</>
			) : null}

			{state.kind === 'subagent' ? (
				<>
					{subagentTemplateOptions.length > 0 ? (
						<label className="ref-settings-field ref-settings-field--compact">
							<span>{t('agentSettings.subTemplateQuickAdd')}</span>
							<VoidSelect
								value=""
								onChange={applySubagentTemplate}
								options={[
									{ value: '', label: t('agentSettings.subTemplatePickPlaceholder') },
									...subagentTemplateOptions,
								]}
							/>
							<small className="ref-settings-field-hint">{t('agentSettings.subTemplateQuickAddHint')}</small>
						</label>
					) : null}
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.subNameAria')}</span>
						<input
							value={state.draft.name}
							onChange={(event) => patchSubagent({ name: event.target.value })}
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.itemScopeStorage')}</span>
						<VoidSelect
							value={state.draft.origin ?? 'user'}
							onChange={(value) => patchSubagent({ origin: value as AgentItemOrigin })}
							options={originOptions}
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.subDesc')}</span>
						<input
							value={state.draft.description}
							onChange={(event) => patchSubagent({ description: event.target.value })}
							placeholder={t('agentSettings.subDescPh')}
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.subMemoryScope')}</span>
						<VoidSelect
							value={state.draft.memoryScope ?? 'none'}
							onChange={(value) =>
								patchSubagent({
									memoryScope: value === 'none' ? undefined : (value as AgentMemoryScope),
								})
							}
							options={memoryOptions}
						/>
						<small className="ref-settings-field-hint">{t('agentSettings.subMemoryScopeHint')}</small>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.subInstr')}</span>
						<textarea
							rows={8}
							value={state.draft.instructions}
							onChange={(event) => patchSubagent({ instructions: event.target.value })}
							placeholder={t('agentSettings.subInstrPh')}
						/>
					</label>
				</>
			) : null}

			{state.kind === 'command' ? (
				<>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.cmdNameAria')}</span>
						<input
							value={state.draft.name}
							onChange={(event) => patchCommand({ name: event.target.value })}
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.slashLabel')}</span>
						<input
							value={state.draft.slash}
							onChange={(event) =>
								patchCommand({ slash: event.target.value.replace(/^\//, '') })
							}
							placeholder="plan"
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.cmdDescField')}</span>
						<input
							value={state.draft.description ?? ''}
							onChange={(event) => patchCommand({ description: event.target.value })}
							placeholder={t('agentSettings.cmdDescFieldPh')}
							autoComplete="off"
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('agentSettings.cmdTemplate')}</span>
						<textarea
							rows={8}
							value={state.draft.body}
							onChange={(event) => patchCommand({ body: event.target.value })}
							placeholder={t('agentSettings.cmdTemplatePh')}
						/>
					</label>
				</>
			) : null}

			<div className="ref-settings-agent-head-actions">
				{isCreate ? (
					<button type="button" className="ref-settings-agent-new-btn" onClick={onClose}>
						{t('common.cancel')}
					</button>
				) : null}
				<button
					type="button"
					className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
					onClick={isCreate ? onSubmit : onClose}
				>
					{isCreate ? t('common.save') : t('common.close')}
				</button>
			</div>
		</SettingsOverlayDrawer>
	);
}
