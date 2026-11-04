// info OneBot 渠道3 面板开关：群管、运营玩法、省 token 与 agent 工具
import { useCallback, useMemo } from 'react';
import type {
	OneBotAgentToolRole,
	OneBotBridgeConfig,
	OneBotGroupAdminItem,
	OneBotOperationItem,
} from '../../../types/botSettingsTypes';
import type { TFunction } from '../../../i18n';

const GROUP_ADMIN_ITEMS: readonly OneBotGroupAdminItem[] = [
	'mute',
	'unmute',
	'kick',
	'clear',
	'notice',
	'essence',
	'card',
	'title',
	'setAdmin',
	'unsetAdmin',
];
const OPERATION_ITEMS: readonly OneBotOperationItem[] = [
	'checkin',
	'points',
	'fortune',
	'dice',
	'idiom',
	'poll',
	'todo',
	'leaderboard',
	'reminder',
	'broadcast',
	'webhook',
	'joinApproval',
	'dailyReport',
];
const AGENT_ROLES: readonly OneBotAgentToolRole[] = [
	'guest',
	'member',
	'admin',
	'owner',
];

/** 默认省 token 阈值 */
const DEFAULT_TOKEN_SAVING_THRESHOLD = 40;

/** 表单入参 */
type OneBotFeatureFieldsProps = {
	/** 翻译函数 */
	t: TFunction;
	/** 当前桥接配置 */
	onebot: OneBotBridgeConfig;
	/** 局部补丁回写 */
	onPatch: (patch: Partial<OneBotBridgeConfig>) => void;
};

/**
 * OneBot 渠道3 开关分组：默认全关，逐项开启
 */
export function OneBotFeatureFields({ t, onebot, onPatch }: OneBotFeatureFieldsProps) {
	// info 群管子项补丁
	const patchGroupItem = useCallback(
		(key: OneBotGroupAdminItem, checked: boolean) => {
			onPatch({
				groupAdminItems: {
					...(onebot.groupAdminItems ?? {}),
					[key]: checked,
				},
			});
		},
		[onebot.groupAdminItems, onPatch],
	);

	// info 运营玩法子项补丁
	const patchOperationItem = useCallback(
		(key: OneBotOperationItem, checked: boolean) => {
			onPatch({
				operationItems: {
					...(onebot.operationItems ?? {}),
					[key]: checked,
				},
			});
		},
		[onebot.operationItems, onPatch],
	);

	// info 省 token 阈值：仅接受正整数，非法回退 undefined
	const handleThresholdChange = useCallback(
		(raw: string) => {
			const parsed = Number.parseInt(raw, 10);
			onPatch({
				tokenSavingThreshold:
					Number.isFinite(parsed) && parsed > 0 ? parsed : undefined,
			});
		},
		[onPatch],
	);

	// info 群管子项文案
	const groupAdminLabels = useMemo(
		() =>
			GROUP_ADMIN_ITEMS.map((item) => ({
				key: item,
				label: t(`settings.bots.onebot.feature.groupAdminItem.${item}`),
			})),
		[t],
	);

	// info 运营玩法子项文案
	const operationLabels = useMemo(
		() =>
			OPERATION_ITEMS.map((item) => ({
				key: item,
				label: t(`settings.bots.onebot.feature.operationItem.${item}`),
			})),
		[t],
	);

	return (
		<div className="ref-settings-bot-platform-stack">
			<div className="ref-settings-bot-preference-card">
				<div className="ref-settings-bot-preference-copy">
					<strong>{t('settings.bots.onebot.feature.groupAdmin')}</strong>
					<p>{t('settings.bots.onebot.feature.groupAdminDesc')}</p>
				</div>
				<div className="ref-settings-bot-grid">
					<label className="ref-settings-bot-inline-check">
						<input
							type="checkbox"
							checked={onebot.groupAdminEnabled === true}
							onChange={(event) => onPatch({ groupAdminEnabled: event.target.checked })}
						/>
						<span>{t('settings.bots.onebot.feature.groupAdminEnabled')}</span>
					</label>
					{groupAdminLabels.map((item) => (
						<label key={item.key} className="ref-settings-bot-inline-check">
							<input
								type="checkbox"
								checked={onebot.groupAdminItems?.[item.key] === true}
								onChange={(event) => patchGroupItem(item.key, event.target.checked)}
							/>
							<span>{item.label}</span>
						</label>
					))}
				</div>
			</div>

			<div className="ref-settings-bot-preference-card">
				<div className="ref-settings-bot-preference-copy">
					<strong>{t('settings.bots.onebot.feature.operations')}</strong>
					<p>{t('settings.bots.onebot.feature.operationsDesc')}</p>
				</div>
				<div className="ref-settings-bot-grid">
					<label className="ref-settings-bot-inline-check">
						<input
							type="checkbox"
							checked={onebot.operationsEnabled === true}
							onChange={(event) => onPatch({ operationsEnabled: event.target.checked })}
						/>
						<span>{t('settings.bots.onebot.feature.operationsEnabled')}</span>
					</label>
					{operationLabels.map((item) => (
						<label key={item.key} className="ref-settings-bot-inline-check">
							<input
								type="checkbox"
								checked={onebot.operationItems?.[item.key] === true}
								onChange={(event) => patchOperationItem(item.key, event.target.checked)}
							/>
							<span>{item.label}</span>
						</label>
					))}
				</div>
			</div>

			<div className="ref-settings-bot-preference-card">
				<div className="ref-settings-bot-preference-copy">
					<strong>{t('settings.bots.onebot.feature.tokenSaving')}</strong>
					<p>{t('settings.bots.onebot.feature.tokenSavingDesc')}</p>
				</div>
				<div className="ref-settings-bot-grid">
					<label className="ref-settings-bot-inline-check">
						<input
							type="checkbox"
							checked={onebot.tokenSavingEnabled === true}
							onChange={(event) => onPatch({ tokenSavingEnabled: event.target.checked })}
						/>
						<span>{t('settings.bots.onebot.feature.tokenSavingEnabled')}</span>
					</label>
					<label className="ref-settings-field">
						<span>{t('settings.bots.onebot.feature.tokenSavingThreshold')}</span>
						<input
							type="number"
							min={1}
							value={onebot.tokenSavingThreshold ?? ''}
							onChange={(event) => handleThresholdChange(event.target.value)}
							placeholder={String(DEFAULT_TOKEN_SAVING_THRESHOLD)}
						/>
					</label>
				</div>
			</div>

			<div className="ref-settings-bot-preference-card">
				<div className="ref-settings-bot-preference-copy">
					<strong>{t('settings.bots.onebot.feature.agentTools')}</strong>
					<p>{t('settings.bots.onebot.feature.agentToolsDesc')}</p>
				</div>
				<div className="ref-settings-bot-grid">
					<label className="ref-settings-bot-inline-check">
						<input
							type="checkbox"
							checked={onebot.agentToolsEnabled === true}
							onChange={(event) => onPatch({ agentToolsEnabled: event.target.checked })}
						/>
						<span>{t('settings.bots.onebot.feature.agentToolsEnabled')}</span>
					</label>
					<label className="ref-settings-field">
						<span>{t('settings.bots.onebot.feature.agentToolsRole')}</span>
						<div className="ref-settings-bot-segment">
							{AGENT_ROLES.map((role) => (
								<button
									key={role}
									type="button"
									className={`ref-settings-bot-segment-btn ${
										(onebot.agentToolsRoleAccess ?? 'guest') === role ? 'is-active' : ''
									}`}
									onClick={() => onPatch({ agentToolsRoleAccess: role })}
								>
									<span>{t(`settings.bots.onebot.feature.role.${role}`)}</span>
								</button>
							))}
						</div>
					</label>
					<label className="ref-settings-field">
						<span>{t('settings.bots.onebot.feature.webhookToken')}</span>
						<input
							type="password"
							value={onebot.webhookToken ?? ''}
							onChange={(event) => onPatch({ webhookToken: event.target.value })}
							autoComplete="off"
						/>
						<p className="ref-settings-field-hint">
							{t('settings.bots.onebot.feature.webhookTokenHint')}
						</p>
					</label>
				</div>
			</div>
		</div>
	);
}
