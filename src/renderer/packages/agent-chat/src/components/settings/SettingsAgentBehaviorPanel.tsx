import { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import type { AgentCustomization, AgentToolPermissionRule, RetryFallbackOn, ShellPermissionMode, ToolPermissionBehavior } from '../../types/agentSettingsTypes';
import { defaultAgentCustomization } from '../../types/agentSettingsTypes';
import { VoidSelect } from '../common/VoidSelect';
import { AccountChip, AccountPicker } from './SettingsAgentRuntimeCards.styles';
import { SettingsOverlayDrawer, SettingsOverlayModal, settingsOverlayConfirm } from './SettingsOverlayShells';
import type { UserModelEntry, UserLlmProvider } from '../../utils/modelCatalog';
import { providerDisplayLabel } from '../../utils/modelCatalog';
import { getShellPermissionMode, shellPermissionModeToAgentPatch } from '../../types/shellPermissionMode';
import {
	buildMaxToolRoundsOptions,
	parseMaxToolRoundsOptionValue,
	resolveMaxToolRoundsOptionValue,
	withCurrentNumericOption,
} from '../../utils/maxToolRoundsSetting';
import {
	AGENT_NUMERIC_FIELD_SPECS,
	sanitizeAgentNumericFields,
} from '../../utils/agentNumericFieldValidation';
import { AgentNumericInputField } from './AgentNumericSettingField';
import { AgentNumericSelectField } from './AgentNumericSelectField';
import { SettingsGitAutofetchCard } from './SettingsGitAutofetchCard';
import { SettingsTerminalCard } from './SettingsTerminalCard';
import { ScmSettingsSection } from './ScmSettingsSection';
import { SettingsCostGateCard } from './SettingsCostGateCard';
import { SettingsBlobExternalizationCard } from './SettingsBlobExternalizationCard';
import { SettingsBlobBrokerCard } from './SettingsBlobBrokerCard';
import { SettingsStableKnowledgeCard } from './SettingsStableKnowledgeCard';
import { SettingsRestrictedFoldersCard } from './SettingsRestrictedFoldersCard';
import { SettingsCompactionThresholdsCard } from './SettingsCompactionThresholdsCard';
import { SettingsAgentTransportCard } from './SettingsAgentTransportCard';
import { SettingsAgentSubagentExecutionCard } from './SettingsAgentSubagentExecutionCard';
import { SettingsAccountPoolCard } from './SettingsAccountPoolCard';
import { SettingsAuxiliaryModelPolicyCard } from './SettingsAuxiliaryModelPolicyCard';
import { SettingsWaitWindowCard } from './SettingsWaitWindowCard';
import { isPlanMaxInFlightExceeded, lookupProviderPlanMaxInFlight } from '../../vendor/shared/ide/providerPlanLimit';
import { SettingsProvenanceCardView } from './SettingsProvenanceCard';
import { SettingsFieldAuxFromProvenance } from './SettingsFieldAux';
import { useSettingsProvenance } from '../../hooks/useSettingsProvenance';
import { AGENT_BEHAVIOR_PROVENANCE_KEYS } from './agentBehaviorProvenanceKeys';
import { dedupeToolPermissionRules } from '../../utils/toolPermissionRules';

/** 单轮硬超时未设置时的展示缺省（4 小时，与主进程 DEFAULT_ROUND_HARD_TIMEOUT_MS 同口径语义） */
const DEFAULT_ROUND_HARD_TIMEOUT_OPTION = 14_400_000;

/** 行为分组来源键清单（模块级固定，避免 Hook 依赖每次渲染重建） */
const AGENT_BEHAVIOR_PROVENANCE_KEY_IDS = AGENT_BEHAVIOR_PROVENANCE_KEYS.map(
	(item) => item.id,
);

function newToolPermRuleId(): string {
	return globalThis.crypto?.randomUUID?.() ?? `tpr-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function IconTrash({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M3 6h18M8 6V4h8v2M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M10 11v6M14 11v6" strokeLinecap="round" />
		</svg>
	);
}

function removeToolPermissionRuleAt(list: AgentToolPermissionRule[], index: number): AgentToolPermissionRule[] {
	const target = list[index];
	if (!target) return list;
	if (target.id) {
		return list.filter((r) => r.id !== target.id);
	}
	return list.filter((_, i) => i !== index);
}

type Props = {
	value: AgentCustomization;
	onChange: (next: AgentCustomization) => void;
	/** 是否已打开工作区（自动抓取卡据此置灰） */
	workspaceOpen: boolean;
	/** 模型条目（模型回退选择数据源） */
	modelEntries?: UserModelEntry[];
	/** 模型提供商（回退模型选项展示） */
	modelProviders?: UserLlmProvider[];
};

export function SettingsAgentBehaviorPanel({ value, onChange, workspaceOpen, modelEntries = [], modelProviders = [] }: Props) {
	const { t } = useI18n();
	const v = {
		...defaultAgentCustomization(),
		...value,
		toolPermissionRules: dedupeToolPermissionRules(value.toolPermissionRules ?? []),
	};

	// info 来源键清单固定，仅设置值变化时防抖刷新，供来源卡片与字段辅助信息共用
	const provenance = useSettingsProvenance({
		keys: AGENT_BEHAVIOR_PROVENANCE_KEY_IDS,
		revision: value,
	});
	const provenanceEntries = provenance.entries;

	// info 已配置 provider 中最严格的计划并发上限：用于 provider 并发字段联动提示
	const tightestPlan = useMemo(() => {
		let best: { providerId: string; plan: number } | null = null;
		for (const provider of modelProviders) {
			const plan = lookupProviderPlanMaxInFlight(provider.id);
			if (plan !== undefined && (best === null || plan < best.plan)) {
				best = { providerId: provider.id, plan };
			}
		}
		return best;
	}, [modelProviders]);
	// info 当前全局并发是否超过该计划上限（超出时运行时按计划收敛）
	const providerConcurrencyOverPlan =
		tightestPlan !== null && isPlanMaxInFlightExceeded(tightestPlan.plan, v.providerMaxConcurrency);

	/** 写入前清洗数值字段：非法值回退未设置态，禁止污染保存链路 */
	const patch = (p: Partial<AgentCustomization>) => {
		const next = { ...v, ...p };
		onChange(sanitizeAgentNumericFields(next));
	};

	const toolRuleBehaviorOptions = useMemo(
		() => [
			{ value: 'allow', label: t('agentBehavior.toolRuleAllow') },
			{ value: 'deny', label: t('agentBehavior.toolRuleDeny') },
			{ value: 'ask', label: t('agentBehavior.toolRuleAsk') },
		],
		[t]
	);

	/** 意外停检测模式选项 */
	const unexpectedStopOptions = useMemo(
		() => [
			{ value: 'mechanical', label: t('agentSettings.unexpectedStopMechanical') },
			{ value: 'smart', label: t('agentSettings.unexpectedStopSmart') },
			{ value: 'none', label: t('agentSettings.unexpectedStopNone') },
		],
		[t]
	);

	/** 工具权限规则编辑态（index=-1 表示新增草稿） */
	const [toolRuleEditor, setToolRuleEditor] = useState<{
		mode: 'create' | 'edit';
		index: number;
		draft: AgentToolPermissionRule;
	} | null>(null);
	/** xdev 设备白名单抽屉开关 */
	const [xdevOpen, setXdevOpen] = useState(false);
	/** xdev 设备输入草稿 */
	const [xdevDraft, setXdevDraft] = useState('');

	/** 当前 xdev 设备列表 */
	const xdevDevices = v.xdevInlineDevices ?? [];

	/** 打开新增工具权限规则弹窗 */
	const openToolRuleCreate = () => {
		setToolRuleEditor({
			mode: 'create',
			index: -1,
			draft: {
				id: newToolPermRuleId(),
				behavior: 'allow',
				toolName: 'Bash',
				ruleContent: '',
			},
		});
	};

	/** 打开编辑工具权限规则弹窗 */
	const openToolRuleEdit = (rule: AgentToolPermissionRule, index: number) => {
		setToolRuleEditor({ mode: 'edit', index, draft: { ...rule } });
	};

	/** 工具权限规则草稿变更：编辑既有规则时即时落盘，新增仅更新草稿 */
	const handleToolRuleDraft = (partial: Partial<AgentToolPermissionRule>) => {
		if (!toolRuleEditor) {
			return;
		}
		const nextDraft = { ...toolRuleEditor.draft, ...partial };
		setToolRuleEditor({ ...toolRuleEditor, draft: nextDraft });
		if (toolRuleEditor.mode === 'edit') {
			const list = [...(v.toolPermissionRules ?? [])];
			list[toolRuleEditor.index] = nextDraft;
			patch({ toolPermissionRules: list });
		}
	};

	/** 工具权限规则弹窗确认：新增规则写入列表，编辑规则直接关闭 */
	const handleToolRuleSubmit = () => {
		if (!toolRuleEditor) {
			return;
		}
		if (toolRuleEditor.mode === 'create') {
			patch({ toolPermissionRules: [...(v.toolPermissionRules ?? []), toolRuleEditor.draft] });
		}
		setToolRuleEditor(null);
	};

	/** 删除工具权限规则前二次确认（避免误删规则） */
	const requestRemoveToolRule = (rule: AgentToolPermissionRule, index: number) => {
		settingsOverlayConfirm({
			title: t('common.confirmDelete'),
			content: rule.toolName,
			okText: t('common.delete'),
			cancelText: t('common.cancel'),
			danger: true,
			onOk: () => patch({ toolPermissionRules: removeToolPermissionRuleAt(v.toolPermissionRules ?? [], index) }),
		});
	};

	/** 新增 xdev 设备（支持逗号/换行批量录入并去重） */
	const addXdevDevices = () => {
		const parts = xdevDraft
			.split(/[,\n]/)
			.map((part) => part.trim())
			.filter((part) => part !== '');
		if (parts.length === 0) {
			return;
		}
		const merged = [...xdevDevices];
		for (const part of parts) {
			if (!merged.includes(part)) {
				merged.push(part);
			}
		}
		patch({ xdevInlineDevices: merged });
		setXdevDraft('');
	};

	/** 移除单个 xdev 设备 */
	const removeXdevDevice = (device: string) => {
		patch({ xdevInlineDevices: xdevDevices.filter((item) => item !== device) });
	};

	/** 单轮硬超时档位（0=不限制；缺省 1h 轮级墙钟末级兜底，超出即中止本轮） */
	const roundHardTimeoutOptions = useMemo(() => {
		const base = [
			{ value: '0', label: t('agentSettings.roundHardTimeoutUnlimited') },
			{ value: '1800000', label: t('agentSettings.roundHardTimeout30m') },
			{ value: '3600000', label: t('agentSettings.roundHardTimeout1h') },
			{ value: '7200000', label: t('agentSettings.roundHardTimeout2h') },
			{ value: '14400000', label: t('agentSettings.roundHardTimeout4h') },
		];
		// info 外部配置写入的非档位值补进选项，保证显示可回选
		return withCurrentNumericOption(base, String(v.roundHardTimeoutMs ?? DEFAULT_ROUND_HARD_TIMEOUT_OPTION));
	}, [t, v.roundHardTimeoutMs]);

	/** 工具审批空闲超时档位（0=关闭；缺省关闭，高风险工具不参与自动拒绝） */
	const toolApprovalIdleTimeoutOptions = useMemo(
		() => [
			{ value: '0', label: t('agentSettings.toolApprovalIdleTimeoutOff') },
			{ value: '60000', label: t('agentSettings.toolApprovalIdleTimeout60s') },
			{ value: '120000', label: t('agentSettings.toolApprovalIdleTimeout120s') },
			{ value: '300000', label: t('agentSettings.toolApprovalIdleTimeout300s') },
		],
		[t]
	);

	/** ask 表单超时档位（秒，0=关闭；默认关闭） */
	const askTimeoutOptions = useMemo(
		() => [
			{ value: '0', label: t('agentSettings.askTimeoutOff') },
			{ value: '15', label: t('agentSettings.askTimeout15s') },
			{ value: '30', label: t('agentSettings.askTimeout30s') },
			{ value: '60', label: t('agentSettings.askTimeout60s') },
			{ value: '120', label: t('agentSettings.askTimeout120s') },
			{ value: '300', label: t('agentSettings.askTimeout300s') },
		],
		[t]
	);

	/** 单轮最大工具步数档位（0=不限制；未设置=默认 50，与主进程 resolveAgentMaxStepsFromRaw 语义一致） */
	const maxToolRoundsOptions = useMemo(
		() =>
			buildMaxToolRoundsOptions({
				defaultLabel: t('agentSettings.maxToolRoundsDefault'),
				unlimitedLabel: t('agentSettings.maxToolRoundsUnlimited'),
				current: v.maxToolRounds,
			}),
		[t, v.maxToolRounds]
	);

	/** 模型回退候选选项（模型名 + 提供商展示；沿用角色模型面板范式） */
	const retryFallbackOptions = useMemo(
		() =>
			modelEntries.map((entry) => {
				const providerName = providerDisplayLabel(entry.providerId, modelProviders);
				const modelName = (entry.displayName ?? '').trim() || entry.requestName || entry.id;
				return {
					value: entry.id,
					label: providerName ? `${modelName} (${providerName})` : modelName,
				};
			}),
		[modelEntries, modelProviders]
	);

	/** 模型回退触发策略选项 */
	const retryFallbackOnOptions = useMemo(
		() => [
			{ value: 'any', label: t('agentSettings.retryFallbackOnAny') },
			{ value: 'usage-limit', label: t('agentSettings.retryFallbackOnUsageLimit') },
			{ value: 'except-usage-limit', label: t('agentSettings.retryFallbackOnExceptUsageLimit') },
		],
		[t]
	);

	return (
		<div className="ref-settings-panel ref-settings-panel--agent">
			{/* 设置来源：展示行为分组各设置项的生效来源层与已改计数 */}
			<SettingsProvenanceCardView keys={AGENT_BEHAVIOR_PROVENANCE_KEYS} {...provenance} />
			<div className="ref-settings-agent-card ref-settings-agent-card--behavior">
				<div className="ref-settings-agent-card-title">
					{t('agentBehavior.executionTitle')}
				</div>
				<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section">
					<span>{t('agentBehavior.shellPermissionMode')}</span>
					<p className="ref-settings-agent-card-desc ref-settings-a-desc-inline">
						{t('agentBehavior.shellPermissionModeDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentBehavior.shellPermissionMode')}
						value={getShellPermissionMode(v)}
						onChange={(next) => patch(shellPermissionModeToAgentPatch(next as ShellPermissionMode))}
						options={[
							{ value: 'always', label: t('agent.commandPermission.always') },
							{ value: 'rules', label: t('agent.commandPermission.rules') },
							{ value: 'ask_every_time', label: t('agent.commandPermission.askEvery') },
						]}
					/>
					<SettingsFieldAuxFromProvenance
						settingId="agent.shellPermissionMode"
						entry={provenanceEntries['agent.shellPermissionMode']}
					/>
				</label>
				{getShellPermissionMode(v) === 'rules' ? (
					<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
						<div>
							<div className="ref-settings-agent-card-title">{t('agent.settings.skipSafeShell')}</div>
							<p className="ref-settings-agent-card-desc">{t('agentSettings.safetySkipDesc')}</p>
							<SettingsFieldAuxFromProvenance
								settingId="agent.skipSafeShellCommandsConfirm"
								entry={provenanceEntries['agent.skipSafeShellCommandsConfirm']}
							/>
						</div>
						<button
							type="button"
							className={`ref-settings-toggle ${v.skipSafeShellCommandsConfirm !== false ? 'is-on' : ''}`}
							role="switch"
							aria-checked={v.skipSafeShellCommandsConfirm !== false}
							onClick={() =>
								patch({
									skipSafeShellCommandsConfirm: v.skipSafeShellCommandsConfirm === false ? true : false,
								})
							}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				) : null}
				{getShellPermissionMode(v) === 'rules' ? (
					<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
						<div>
							<div className="ref-settings-agent-card-title">{t('agent.settings.autoReview.title')}</div>
							<p className="ref-settings-agent-card-desc">
								{t('agent.settings.autoReview.desc')}
								{t('agent.settings.autoReview.costNote')}
							</p>
						</div>
						<button
							type="button"
							className={`ref-settings-toggle ${v.autoReviewEnabled === true ? 'is-on' : ''}`}
							role="switch"
							aria-checked={v.autoReviewEnabled === true}
							aria-label={t('agent.settings.autoReview.title')}
							onClick={() => patch({ autoReviewEnabled: v.autoReviewEnabled !== true })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				) : null}
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agent.settings.confirmWrites')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.safetyWritesDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.confirmWritesBeforeExecute === true ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.confirmWritesBeforeExecute === true}
						onClick={() => patch({ confirmWritesBeforeExecute: v.confirmWritesBeforeExecute !== true })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.hideSecretsTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.hideSecretsDesc')}</p>
						<SettingsFieldAuxFromProvenance
							settingId="agent.hideSecrets"
							entry={provenanceEntries['agent.hideSecrets']}
						/>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.hideSecrets === true ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.hideSecrets === true}
						onClick={() => patch({ hideSecrets: v.hideSecrets !== true })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.referencesEditableTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.referencesEditableDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.referencesEditable === true ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.referencesEditable === true}
						onClick={() => patch({ referencesEditable: v.referencesEditable !== true })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.ptyChannelTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.ptyChannelDesc')}</p>
						<SettingsFieldAuxFromProvenance
							settingId="agent.ptyChannelEnabled"
							entry={provenanceEntries['agent.ptyChannelEnabled']}
						/>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.ptyChannelEnabled !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.ptyChannelEnabled !== false}
						onClick={() => patch({ ptyChannelEnabled: v.ptyChannelEnabled === false })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.backgroundCommandTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.backgroundCommandDesc')}</p>
						<SettingsFieldAuxFromProvenance
							settingId="agent.backgroundCommandEnabled"
							entry={provenanceEntries['agent.backgroundCommandEnabled']}
						/>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.backgroundCommandEnabled !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.backgroundCommandEnabled !== false}
						onClick={() => patch({ backgroundCommandEnabled: v.backgroundCommandEnabled === false })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.serviceChannelTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.serviceChannelDesc')}</p>
						<SettingsFieldAuxFromProvenance
							settingId="agent.serviceChannelEnabled"
							entry={provenanceEntries['agent.serviceChannelEnabled']}
						/>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.serviceChannelEnabled === true ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.serviceChannelEnabled === true}
						onClick={() => patch({ serviceChannelEnabled: v.serviceChannelEnabled !== true })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<AgentNumericInputField
					label={t('agentSettings.serviceRegistryLimitLabel')}
					description={t('agentSettings.serviceRegistryLimitDesc')}
					spec={AGENT_NUMERIC_FIELD_SPECS.serviceRegistryLimit}
					value={v.serviceRegistryLimit}
					onCommit={(next) => patch({ serviceRegistryLimit: next })}
					className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section"
					descClassName="ref-settings-agent-card-desc ref-settings-a-desc-inline"
					descriptionPlacement="after"
				/>
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.xdevToolsTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.xdevToolsDesc')}</p>
						<SettingsFieldAuxFromProvenance
							settingId="agent.xdevTools"
							entry={provenanceEntries['agent.xdevTools']}
						/>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.xdevTools !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.xdevTools !== false}
						onClick={() => patch({ xdevTools: v.xdevTools === false })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section">
					<span>{t('agentSettings.xdevDocsLabel')}</span>
					<p className="ref-settings-agent-card-desc ref-settings-a-desc-inline">
						{t('agentSettings.xdevDocsDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.xdevDocsLabel')}
						value={v.xdevDocs ?? 'catalog'}
						onChange={(next) => patch({ xdevDocs: next as 'inline' | 'builtins' | 'catalog' })}
						options={[
							{ value: 'catalog', label: t('agentSettings.xdevDocsCatalog') },
							{ value: 'builtins', label: t('agentSettings.xdevDocsBuiltins') },
							{ value: 'inline', label: t('agentSettings.xdevDocsInline') },
						]}
					/>
				</label>
				<div className="ref-settings-field ref-settings-field--compact ref-settings-a-field-tight">
					<span>{t('agentSettings.xdevInlineLabel')}</span>
					<p className="ref-settings-agent-card-desc ref-settings-a-desc-inline">
						{t('agentSettings.xdevInlineDesc')}
					</p>
					<div className="ref-settings-agent-card-row">
						<input
							type="text"
							className="ref-settings-agent-number ref-settings-a-input-full"
							aria-label={t('agentSettings.xdevInlineLabel')}
							value={xdevDevices.join(', ')}
							readOnly
						/>
						<button
							type="button"
							className="ref-settings-agent-new-btn"
							onClick={() => setXdevOpen(true)}
						>
							{t('common.edit')}
						</button>
					</div>
				</div>
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.mistakeLimitTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.mistakeLimitDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.mistakeLimitEnabled !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.mistakeLimitEnabled !== false}
						onClick={() => patch({ mistakeLimitEnabled: v.mistakeLimitEnabled === false })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced-center">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.maxMistakesLabel')}</div>
					</div>
					<input
						type="number"
						min={2}
						max={30}
						className="ref-settings-agent-number"
						value={v.maxConsecutiveMistakes ?? 5}
						onChange={(e) => {
							const n = parseInt(e.target.value, 10);
							if (!Number.isFinite(n)) return;
							patch({ maxConsecutiveMistakes: Math.min(30, Math.max(2, n)) });
						}}
					/>
				</div>
				{/* info 单轮硬超时：整轮墙钟末级兜底（缺省 1h，0=不限制）；长任务被中途掐断时可放宽或关闭 */}
				<AgentNumericSelectField
					label={t('agentSettings.roundHardTimeoutLabel')}
					description={t('agentSettings.roundHardTimeoutDesc')}
					spec={AGENT_NUMERIC_FIELD_SPECS.roundHardTimeoutMs}
					value={v.roundHardTimeoutMs}
					options={roundHardTimeoutOptions}
					onCommit={(next) => patch({ roundHardTimeoutMs: next })}
					className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section"
					descClassName="ref-settings-agent-card-desc ref-settings-a-desc-inline"
				/>
				{/* info 工具审批空闲超时：审批卡长时间无操作时自动拒绝（缺省关闭） */}
				<AgentNumericSelectField
					label={t('agentSettings.toolApprovalIdleTimeoutLabel')}
					description={t('agentSettings.toolApprovalIdleTimeoutDesc')}
					spec={AGENT_NUMERIC_FIELD_SPECS.toolApprovalIdleTimeoutMs}
					value={v.toolApprovalIdleTimeoutMs}
					options={toolApprovalIdleTimeoutOptions}
					onCommit={(next) => patch({ toolApprovalIdleTimeoutMs: next })}
					className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section"
					descClassName="ref-settings-agent-card-desc ref-settings-a-desc-inline"
				/>
				{/* info ask 表单超时：非计划模式超时按预选值提交；默认关闭 */}
				<AgentNumericSelectField
					label={t('agentSettings.askTimeoutLabel')}
					description={t('agentSettings.askTimeoutDesc')}
					spec={AGENT_NUMERIC_FIELD_SPECS.askTimeoutSeconds}
					value={v.askTimeoutSeconds}
					options={askTimeoutOptions}
					onCommit={(next) => patch({ askTimeoutSeconds: next })}
					className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section"
					descClassName="ref-settings-agent-card-desc ref-settings-a-desc-inline"
				/>
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.askNotifyLabel')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.askNotifyDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.askNotifyEnabled !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.askNotifyEnabled !== false}
						onClick={() => patch({ askNotifyEnabled: v.askNotifyEnabled === false })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.askReadAloudLabel')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.askReadAloudDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.askReadAloud === true ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.askReadAloud === true}
						onClick={() => patch({ askReadAloud: v.askReadAloud !== true })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				{/* info 单轮最大工具步数：0=不限制（Infinity），未设置=默认 50；长任务被步数上限收口时可放宽 */}
				<AgentNumericSelectField
					label={t('agentSettings.maxToolRoundsLabel')}
					description={t('agentSettings.maxToolRoundsDesc')}
					spec={AGENT_NUMERIC_FIELD_SPECS.maxToolRounds}
					value={v.maxToolRounds}
					options={maxToolRoundsOptions}
					onCommit={(next) => patch({ maxToolRounds: next })}
					className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section"
					descClassName="ref-settings-agent-card-desc ref-settings-a-desc-inline"
					resetToUnset
					resolveOptionValue={resolveMaxToolRoundsOptionValue}
					parseOptionValue={parseMaxToolRoundsOptionValue}
				/>
				{/* info workpool 并发上限：keep-alive 子代理池的 worker 并发数（默认 4） */}
				<div>
					<AgentNumericSelectField
						label={t('agentSettings.workpoolConcurrencyLabel')}
						description={t('agentSettings.workpoolConcurrencyDesc')}
						spec={AGENT_NUMERIC_FIELD_SPECS.workpoolMaxConcurrency}
						value={v.workpoolMaxConcurrency}
						options={[
							{ value: '1', label: '1' },
							{ value: '2', label: '2' },
							{ value: '3', label: '3' },
							{ value: '4', label: '4' },
							{ value: '6', label: '6' },
							{ value: '8', label: '8' },
						]}
						onCommit={(next) => patch({ workpoolMaxConcurrency: next })}
						className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section"
						descClassName="ref-settings-agent-card-desc ref-settings-a-desc-inline"
					/>
					<SettingsFieldAuxFromProvenance
						settingId="agent.workpoolMaxConcurrency"
						entry={provenanceEntries['agent.workpoolMaxConcurrency']}
					/>
				</div>
				{/* info provider 并发上限：同一 provider 在途请求数（0=不限；环境变量优先） */}
				<AgentNumericSelectField
					label={t('agentSettings.providerConcurrencyLabel')}
					description={t('agentSettings.providerConcurrencyDesc')}
					spec={AGENT_NUMERIC_FIELD_SPECS.providerMaxConcurrency}
					value={v.providerMaxConcurrency}
					options={[
						{ value: '0', label: t('agentSettings.providerConcurrencyUnlimited') },
						{ value: '1', label: '1' },
						{ value: '2', label: '2' },
						{ value: '3', label: '3' },
						{ value: '4', label: '4' },
						{ value: '6', label: '6' },
						{ value: '8', label: '8' },
					]}
					onCommit={(next) => patch({ providerMaxConcurrency: next })}
					className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section"
					descClassName="ref-settings-agent-card-desc ref-settings-a-desc-inline"
				/>
				{/* info provider 计划并发上限联动：超限时提示运行时将按计划收敛 */}
				{tightestPlan ? (
					<p
						className={providerConcurrencyOverPlan ? 'ref-settings-plan-alert' : 'ref-settings-plan-meta'}
						role={providerConcurrencyOverPlan ? 'alert' : undefined}
					>
						{providerConcurrencyOverPlan
							? t('settings.planLimits.overAlert', {
									provider: tightestPlan.providerId,
									configured: String(v.providerMaxConcurrency ?? 0),
									plan: String(tightestPlan.plan),
								})
							: t('settings.planLimits.hint', {
									provider: tightestPlan.providerId,
									plan: String(tightestPlan.plan),
								})}
					</p>
				) : null}
				{/* info 重启后台子代理复活策略：默认丢弃，resume 时按转录冷恢复（隐式模型调用） */}
				<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section">
					<span>{t('agentSettings.backgroundTaskReviveLabel')}</span>
					<p className="ref-settings-agent-card-desc ref-settings-a-desc-inline">
						{t('agentSettings.backgroundTaskReviveDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.backgroundTaskReviveLabel')}
						value={v.backgroundTaskRevive ?? 'discard'}
						onChange={(next) => patch({ backgroundTaskRevive: next === 'resume' ? 'resume' : 'discard' })}
						options={[
							{ value: 'discard', label: t('agentSettings.backgroundTaskReviveDiscard') },
							{ value: 'resume', label: t('agentSettings.backgroundTaskReviveResume') },
						]}
					/>
				</label>
				{/* info 提示词缓存预热模式：off 关闭 / streaming 仅轮内保护 / idle 轮末转空闲续热（默认） */}
				<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section">
					<span>{t('agentSettings.cacheWarmingModeLabel')}</span>
					<p className="ref-settings-agent-card-desc ref-settings-a-desc-inline">
						{t('agentSettings.cacheWarmingModeDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.cacheWarmingModeLabel')}
						value={v.cacheWarmingMode ?? 'idle'}
						onChange={(next) =>
							patch({
								cacheWarmingMode:
									next === 'off' || next === 'streaming' || next === 'idle' ? next : 'idle',
							})
						}
						options={[
							{ value: 'idle', label: t('agentSettings.cacheWarmingModeIdle') },
							{ value: 'streaming', label: t('agentSettings.cacheWarmingModeStreaming') },
							{ value: 'off', label: t('agentSettings.cacheWarmingModeOff') },
						]}
					/>
				</label>
				{/* info 提示词缓存 TTL 档位：short=5m（默认）/ long=1h（需端点支持 extended-cache-ttl） */}
				<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section">
					<span>{t('agentSettings.promptCacheTtlLabel')}</span>
					<p className="ref-settings-agent-card-desc ref-settings-a-desc-inline">
						{t('agentSettings.promptCacheTtlDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.promptCacheTtlLabel')}
						value={v.promptCacheTtl ?? 'short'}
						onChange={(next) => patch({ promptCacheTtl: next === 'long' ? 'long' : 'short' })}
						options={[
							{ value: 'short', label: t('agentSettings.promptCacheTtlShort') },
							{ value: 'long', label: t('agentSettings.promptCacheTtlLong') },
						]}
					/>
				</label>
				{/* info 模型回退：主模型不可用（限流/容量/服务端/用量上限）时自动切换（空=关闭） */}
				<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section">
					<span>{t('agentSettings.retryFallbackLabel')}</span>
					<p className="ref-settings-agent-card-desc ref-settings-a-desc-inline">
						{t('agentSettings.retryFallbackDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.retryFallbackLabel')}
						value={(v.retryFallbackModel ?? '').trim()}
						onChange={(next) => patch({ retryFallbackModel: next.trim() || undefined })}
						options={[
							{ value: '', label: t('agentSettings.retryFallbackOff') },
							...retryFallbackOptions,
						]}
					/>
				</label>
				{/* info 回退触发策略：控制哪些错误触发自动切换（默认 any） */}
				<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-section">
					<span>{t('agentSettings.retryFallbackOnLabel')}</span>
					<p className="ref-settings-agent-card-desc ref-settings-a-desc-inline">
						{t('agentSettings.retryFallbackOnDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.retryFallbackOnLabel')}
						value={v.retryFallbackOn ?? 'any'}
						onChange={(next) => patch({ retryFallbackOn: next as RetryFallbackOn })}
						options={retryFallbackOnOptions}
					/>
				</label>
				{/* info 压缩展示开关：分隔线与节省徽标（缺省全开，可各自关闭） */}
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agent.compactionDivider.settingDividerTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agent.compactionDivider.settingDividerDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.compactionDisplay?.showDivider !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.compactionDisplay?.showDivider !== false}
						onClick={() =>
							patch({
								compactionDisplay: {
									...(v.compactionDisplay ?? {}),
									showDivider: v.compactionDisplay?.showDivider === false,
								},
							})
						}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agent.compactionDivider.settingSavingsTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agent.compactionDivider.settingSavingsDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.compactionDisplay?.showSavings !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.compactionDisplay?.showSavings !== false}
						onClick={() =>
							patch({
								compactionDisplay: {
									...(v.compactionDisplay ?? {}),
									showSavings: v.compactionDisplay?.showSavings === false,
								},
							})
						}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				{/* info 通用自动续跑：模型提前收尾时自动续跑推进未完成工作（默认开启，3 轮） */}
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.autoContinuationTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.autoContinuationDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.autoContinuation?.enabled !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.autoContinuation?.enabled !== false}
						onClick={() =>
							patch({
								autoContinuation: {
									...v.autoContinuation,
									enabled: v.autoContinuation?.enabled === false,
								},
							})
						}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				{/* info 意外停检测：mechanical 确定性承诺检测 / smart 裁判分类 / none 关闭 */}
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.unexpectedStopTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.unexpectedStopDesc')}</p>
					</div>
					<VoidSelect
						ariaLabel={t('agentSettings.unexpectedStopTitle')}
						value={v.unexpectedStopDetection ?? 'mechanical'}
						onChange={(next) => patch({ unexpectedStopDetection: next as 'none' | 'mechanical' | 'smart' })}
						options={unexpectedStopOptions}
					/>
				</div>
				{/* info 子代理完成度探测：周期侧轮自评 0–100%，子任务面板展示进度（默认开启） */}
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.subagentCompletionProbeTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.subagentCompletionProbeDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.subagentCompletionProbe !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.subagentCompletionProbe !== false}
						onClick={() =>
							patch({
								subagentCompletionProbe: v.subagentCompletionProbe === false,
							})
						}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				{/* info 子代理按调用模型：开启后 TaskCreate 才声明 model 字段（默认关闭） */}
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.subagentPerCallModelTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.subagentPerCallModelDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.subagentPerCallModel === true ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.subagentPerCallModel === true}
						onClick={() =>
							patch({
								subagentPerCallModel: v.subagentPerCallModel !== true,
							})
						}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				{/* info 子代理排除 AGENTS.md：默认排除，RULES/alwaysApply 规则照常继承 */}
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.subagentExcludeAgentsMdTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.subagentExcludeAgentsMdDesc')}</p>
						<SettingsFieldAuxFromProvenance
							settingId="agent.subagentExcludeAgentsMd"
							entry={provenanceEntries['agent.subagentExcludeAgentsMd']}
						/>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.subagentExcludeAgentsMd !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.subagentExcludeAgentsMd !== false}
						onClick={() =>
							patch({
								subagentExcludeAgentsMd: v.subagentExcludeAgentsMd === false,
							})
						}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card ref-settings-agent-card--behavior">
				<div className="ref-settings-agent-card-title">{t('agentBehavior.toolRulesTitle')}</div>
				<p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
					{t('agentBehavior.toolRulesDesc')}
				</p>
				{(v.toolPermissionRules ?? []).length === 0 ? (
					<p className="ref-settings-agent-empty ref-settings-a-empty-top">
						{t('agentBehavior.toolRulesEmpty')}
					</p>
				) : null}
				<ul className="ref-settings-agent-list ref-settings-tool-perm-rule-list ref-settings-a-list-top12">
					{(v.toolPermissionRules ?? []).map((rule, idx) => {
						const behaviorLabel =
							toolRuleBehaviorOptions.find((option) => option.value === rule.behavior)?.label ??
							rule.behavior;
						return (
							<li key={rule.id ?? `tp-${idx}`} className="ref-settings-agent-item ref-settings-tool-perm-rule-item">
								<div className="ref-settings-agent-item-head">
									<span className="ref-settings-agent-origin-badge ref-settings-agent-origin-badge--user">
										{behaviorLabel}
									</span>
									<input
										className="ref-settings-agent-item-name"
										value={rule.toolName}
										aria-label={t('agentBehavior.toolRuleToolName')}
										readOnly
									/>
									<button
										type="button"
										className="ref-settings-agent-new-btn"
										onClick={() => openToolRuleEdit(rule, idx)}
									>
										{t('common.edit')}
									</button>
									<button
										type="button"
										className="ref-settings-tool-perm-rule-delete"
										aria-label={t('agentBehavior.toolRuleRemove')}
										onClick={() => requestRemoveToolRule(rule, idx)}
									>
										<IconTrash className="ref-settings-tool-perm-rule-delete-ico" />
									</button>
								</div>
								{rule.ruleContent?.trim() ? (
									<p className="ref-settings-agent-card-desc">{rule.ruleContent}</p>
								) : null}
							</li>
						);
					})}
				</ul>
				<button
					type="button"
					className="ref-settings-agent-new-btn ref-settings-a-newbtn-top"
					onClick={openToolRuleCreate}
				>
					{t('agentBehavior.toolRuleAdd')}
				</button>
				<div className="ref-settings-agent-card-row ref-settings-a-row-top16">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentBehavior.avoidPromptsTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentBehavior.avoidPromptsDesc')}</p>
						<SettingsFieldAuxFromProvenance
							settingId="agent.shouldAvoidPermissionPrompts"
							entry={provenanceEntries['agent.shouldAvoidPermissionPrompts']}
						/>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.shouldAvoidPermissionPrompts === true ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.shouldAvoidPermissionPrompts === true}
						onClick={() => patch({ shouldAvoidPermissionPrompts: v.shouldAvoidPermissionPrompts !== true })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			{/* 四期第八轮扩展设置：成本闸预算（X5）/ blob 外置（AB7）/ 稳定知识块（AF5）/ 受限目录（AA4） */}
			<SettingsCostGateCard value={v} onChange={patch} />
			<SettingsBlobExternalizationCard value={v} onChange={patch} />
			<SettingsBlobBrokerCard value={v} onChange={patch} />
			<SettingsStableKnowledgeCard value={v} onChange={patch} />
			<SettingsRestrictedFoldersCard value={v} onChange={patch} />

			{/* 按模型压缩阈值覆盖（技术债 #9）：匹配键命中即覆盖内置窗口档位表，缺省关闭零漂移 */}
			<SettingsCompactionThresholdsCard value={v} onChange={patch} />

			{/* 传输 / 子代理执行 / 账户池：运行时设置域，缺省关闭或空池时零行为变化 */}
			<SettingsAgentTransportCard value={v} onChange={patch} />
			<SettingsAgentSubagentExecutionCard value={v} onChange={patch} />
			<SettingsAccountPoolCard value={v} onChange={patch} />

			{/* 辅助服务策略：judge / 辅助角色模型限定当前 provider 或关闭 */}
			<SettingsAuxiliaryModelPolicyCard />

			{/* 等待窗口：后台等待的单次上限，根域 wait.windowMs 全局生效 */}
			<SettingsWaitWindowCard />

			{/* Git 自动抓取：后台行为类设置，与执行策略同页 */}
			<SettingsGitAutofetchCard workspaceOpen={workspaceOpen} />

			{/* 终端：会话空闲回收（SA 委派终端不再随面板关闭立即丢失） */}
			<SettingsTerminalCard />

			{/* 源代码管理：视图、提交输入与提交行为偏好 */}
			<ScmSettingsSection />

			{/* 工具权限规则单条编辑弹窗（编辑即时落盘，新增草稿确认后写入） */}
			<SettingsOverlayModal
				open={toolRuleEditor !== null}
				title={`${t('agentBehavior.toolRulesTitle')} · ${
					toolRuleEditor?.mode === 'create' ? t('agentSettings.new') : t('common.edit')
				}`}
				width={520}
				footer={null}
				onClose={() => setToolRuleEditor(null)}
			>
				{toolRuleEditor ? (
					<>
						<label className="ref-settings-field ref-settings-field--compact">
							<span>{t('agentBehavior.toolRuleBehavior')}</span>
							<VoidSelect
								ariaLabel={t('agentBehavior.toolRuleBehavior')}
								value={toolRuleEditor.draft.behavior}
								onChange={(next) =>
									handleToolRuleDraft({ behavior: next as ToolPermissionBehavior })
								}
								options={toolRuleBehaviorOptions}
							/>
						</label>
						<label className="ref-settings-field ref-settings-field--compact">
							<span>{t('agentBehavior.toolRuleToolName')}</span>
							<input
								type="text"
								value={toolRuleEditor.draft.toolName}
								placeholder="Bash"
								onChange={(event) => handleToolRuleDraft({ toolName: event.target.value })}
							/>
						</label>
						<label className="ref-settings-field ref-settings-field--compact">
							<span>{t('agentBehavior.toolRuleContent')}</span>
							<input
								type="text"
								value={toolRuleEditor.draft.ruleContent ?? ''}
								placeholder={t('agentBehavior.toolRuleContentPh')}
								onChange={(event) =>
									handleToolRuleDraft({ ruleContent: event.target.value || undefined })
								}
							/>
						</label>
						<div className="ref-settings-agent-head-actions">
							{toolRuleEditor.mode === 'create' ? (
								<button
									type="button"
									className="ref-settings-agent-new-btn"
									onClick={() => setToolRuleEditor(null)}
								>
									{t('common.cancel')}
								</button>
							) : null}
							<button
								type="button"
								className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
								onClick={
									toolRuleEditor.mode === 'create'
										? handleToolRuleSubmit
										: () => setToolRuleEditor(null)
								}
							>
								{toolRuleEditor.mode === 'create' ? t('common.save') : t('common.close')}
							</button>
						</div>
					</>
				) : null}
			</SettingsOverlayModal>

			{/* xdev 设备白名单抽屉（标签式增删，改动即时落盘） */}
			<SettingsOverlayDrawer
				open={xdevOpen}
				title={`${t('agentSettings.xdevInlineLabel')} · ${t('common.edit')}`}
				width={480}
				onClose={() => setXdevOpen(false)}
			>
				<div className="ref-settings-field">
					<span>{t('agentSettings.xdevInlineDesc')}</span>
					<AccountPicker>
						{xdevDevices.map((device) => (
							<AccountChip
								key={device}
								type="button"
								className="is-on"
								aria-pressed
								onClick={() => removeXdevDevice(device)}
							>
								{device} ×
							</AccountChip>
						))}
					</AccountPicker>
				</div>
				<div className="ref-settings-field ref-settings-field--compact">
					<span>{t('agentSettings.xdevInlineLabel')}</span>
					<div className="ref-settings-tool-perm-rule-fields">
						<input
							type="text"
							placeholder={t('agentSettings.xdevInlinePlaceholder')}
							value={xdevDraft}
							onChange={(event) => setXdevDraft(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === 'Enter') {
									event.preventDefault();
									addXdevDevices();
								}
							}}
						/>
						<button type="button" className="ref-settings-agent-new-btn" onClick={addXdevDevices}>
							{t('common.add')}
						</button>
					</div>
				</div>
				<div className="ref-settings-agent-head-actions">
					<button
						type="button"
						className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
						onClick={() => setXdevOpen(false)}
					>
						{t('common.close')}
					</button>
				</div>
			</SettingsOverlayDrawer>
		</div>
	);
}
