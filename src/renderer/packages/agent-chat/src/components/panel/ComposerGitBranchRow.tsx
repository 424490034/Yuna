import { forwardRef, useCallback } from 'react';
import { AgentCommandPermissionDropdown, type CommandPermissionMode } from './AgentCommandPermissionDropdown';
import { getShellPermissionMode, shellPermissionModeToAgentPatch } from '../../types/shellPermissionMode';
import {
	useAppShellChromeCore,
	useAppShellGitActions,
	useAppShellGitMeta,
	useAppShellSettings,
} from '../shell/appShellContexts';
import {
	classifyGitUnavailableReason,
	gitBranchTriggerTitle,
	type GitUnavailableReason,
} from '../../utils/gitAvailability';
import { ComposerContextMeter } from './ComposerContextMeter';
import { ComposerCostPill, type ComposerCostData } from './ComposerCostPill';
import type { ContextEstimate } from '../../utils/contextMeterFormat';
import { IconChevron, IconGitSCM } from '../common/icons';

export type ComposerContextMeterState = {
	/** 环形进度上限：压缩触发阈值（token；与主进程压缩判定同一刻度） */
	maxTokens: number;
	usedEstimate: ContextEstimate;
	/** 名义上下文窗口（token；阈值折算前的模型窗口，供 tooltip 展示） */
	windowTokens: number;
	/** 未在设置中填写上下文窗口，UI 使用默认 200K */
	isDefaultMax: boolean;
	/** 已开启"更大上下文"：上限扩展至不低于 1M（文案优先于 isDefaultMax） */
	isMaxContext?: boolean;
	/** 本轮发生过压缩（已用自权威值回落，tooltip 标注释放量） */
	compactedThisTurn?: boolean;
	/** 本轮压缩前的历史 token（compactedThisTurn 为 true 时有效） */
	preCompactTokens?: number | null;
};

export type ComposerGitBranchRowProps = {
	/** 打开分支菜单前关闭 + / 模型浮层（与原先 App 内联行为一致） */
	onBeforeToggleGitBranchPicker?: () => void;
	/** 当前模型在设置中填写了上下文窗口时由 ChatComposer 传入 */
	contextMeter?: ComposerContextMeterState | null;
	/** 桌宠费用 pill 数据（会话累计 + 本轮 + 四桶；null=统计关闭自动隐藏） */
	cost?: ComposerCostData | null;
};

/**
 * 输入区 Git 分支行：订阅 Git Meta / Settings，不经过 App 的 sharedComposerProps，
 * 避免 fullStatus 等更新时整份 composer props 引用失效。
 */
export const ComposerGitBranchRow = forwardRef<HTMLButtonElement, ComposerGitBranchRowProps>(
	function ComposerGitBranchRow({ onBeforeToggleGitBranchPicker, contextMeter, cost }, ref) {
		const { shell, t } = useAppShellChromeCore();
		const { gitBranch, gitLines, gitStatusOk, gitBranchPickerOpen } = useAppShellGitMeta();
		const { setGitBranchPickerOpen } = useAppShellGitActions();
		const { agentCustomization, setAgentCustomization } = useAppShellSettings();

		const gitUnavailableReason: GitUnavailableReason = gitStatusOk
			? 'none'
			: classifyGitUnavailableReason(gitLines[0]);
		const commandPermissionMode: CommandPermissionMode = getShellPermissionMode(agentCustomization);

		const onChangeCommandPermissionMode = useCallback(
			async (mode: CommandPermissionMode) => {
				const patch = shellPermissionModeToAgentPatch(mode);
				setAgentCustomization((prev) => ({ ...prev, ...patch }));
				if (!shell) {
					return;
				}
				await shell.invoke('settings:set', { agent: patch });
			},
			[shell, setAgentCustomization]
		);

		return (
			<div className="ref-composer-git-branch-row">
				<span title={t('agent.commandPermission.settingsHint')}>
					<AgentCommandPermissionDropdown
						value={commandPermissionMode}
						onChange={(mode) => void onChangeCommandPermissionMode(mode)}
						alwaysLabel={t('agent.commandPermission.always')}
						rulesLabel={t('agent.commandPermission.rules')}
						askEveryTimeLabel={t('agent.commandPermission.askEvery')}
						ariaLabel={t('agent.commandPermission.aria')}
						disabled={!shell}
					/>
				</span>
				<div className="ref-composer-git-branch-trailing">
					{contextMeter ? (
						<ComposerContextMeter
							maxTokens={contextMeter.maxTokens}
							windowTokens={contextMeter.windowTokens}
							usedEstimate={contextMeter.usedEstimate}
							isDefaultMax={contextMeter.isDefaultMax}
							isMaxContext={contextMeter.isMaxContext}
							compactedThisTurn={contextMeter.compactedThisTurn}
							preCompactTokens={contextMeter.preCompactTokens ?? null}
							t={t}
						/>
					) : null}
					<ComposerCostPill
						sessionCost={cost?.sessionCost ?? null}
						currency={cost?.currency ?? 'USD'}
						turnCost={cost?.turnCost ?? null}
						buckets={cost?.buckets ?? null}
						tokens={cost?.tokens ?? null}
						saved={cost?.saved ?? null}
						forkBaseline={cost?.forkBaseline ?? null}
						t={t}
					/>
					{gitStatusOk ? (
						<button
							ref={ref}
							type="button"
							className="ref-composer-git-branch-trigger"
							title={gitBranchTriggerTitle(t, gitStatusOk, gitUnavailableReason)}
							aria-label={`${t('app.tabGit')}: ${gitBranch}`}
							aria-expanded={gitBranchPickerOpen}
							aria-haspopup="dialog"
							onClick={(e) => {
								e.preventDefault();
								e.stopPropagation();
								onBeforeToggleGitBranchPicker?.();
								setGitBranchPickerOpen((o) => !o);
							}}
						>
							<IconGitSCM className="ref-composer-git-branch-ico" aria-hidden />
							<span className="ref-composer-git-branch-name">{gitBranch}</span>
							<IconChevron className="ref-composer-git-branch-chev" aria-hidden />
						</button>
					) : null}
				</div>
			</div>
		);
	}
);
