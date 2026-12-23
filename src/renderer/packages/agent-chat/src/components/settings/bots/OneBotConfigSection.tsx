// info OneBot 进阶区块：风险未确认时展示入口按钮；确认后提供模式切换与桥接配置表单挂载
import { useCallback } from 'react';
import type { BotIntegrationConfig, OneBotBridgeConfig } from '../../../types/botSettingsTypes';
import type { TFunction } from '../../../i18n';
import { OneBotConfigFields } from './OneBotConfigFields';

/** 空白桥接配置（切模式时的兜底切片） */
const EMPTY_ONEBOT_CONFIG: OneBotBridgeConfig = {
	enabled: false,
	allowUsers: [],
	allowGroups: [],
};
/** 区块入参 */
type OneBotConfigSectionProps = {
	/** 翻译函数 */
	t: TFunction;
	/** 当前编辑中的机器人草稿 */
	draft: BotIntegrationConfig;
	/** 草稿回写回调 */
	onChangeDraft: (next: BotIntegrationConfig) => void;
	/** 全局风险门槛是否已确认 */
	riskAcknowledged: boolean;
	/** 唤起风险确认弹框 */
	onRequestRiskAck: () => void;
};

/**
 * OneBot 进阶区块（挂在 QQ 卡连接区内）：门槛未确认只给入口，确认后开放模式切换与配置表单
 */
export function OneBotConfigSection({
	t,
	draft,
	onChangeDraft,
	riskAcknowledged,
	onRequestRiskAck,
}: OneBotConfigSectionProps) {
	// info 当前是否处于桥接模式（模式 B：platform='onebot'）
	const isBridgeMode = draft.platform === 'onebot';
	// info 当前桥接配置切片（受控读写源）
	const onebot = draft.onebot ?? EMPTY_ONEBOT_CONFIG;

	// info 局部补丁：合并 onebot 切片后回写草稿
	const patchOnebot = useCallback(
		(patch: Partial<OneBotBridgeConfig>) => {
			onChangeDraft({ ...draft, onebot: { ...(draft.onebot ?? EMPTY_ONEBOT_CONFIG), ...patch } });
		},
		[draft, onChangeDraft],
	);

	// info 切到桥接模式：platform 改写 'onebot' 并标记启用（官方凭据切片保留，便于往返）
	const enterBridgeMode = useCallback(() => {
		onChangeDraft({
			...draft,
			platform: 'onebot',
			onebot: { ...(draft.onebot ?? EMPTY_ONEBOT_CONFIG), enabled: true },
		});
	}, [draft, onChangeDraft]);

	// info 切回官方模式：platform 改写 'qq' 并关闭桥接标记
	const exitBridgeMode = useCallback(() => {
		onChangeDraft({
			...draft,
			platform: 'qq',
			onebot: { ...(draft.onebot ?? EMPTY_ONEBOT_CONFIG), enabled: false },
		});
	}, [draft, onChangeDraft]);

	// info 模式切换：A→B 需已确认风险，未确认时唤起风险弹框；B→A 直接切换
	const handleModeChange = useCallback(
		(mode: 'official' | 'bridge') => {
			if (mode === 'bridge') {
				if (!riskAcknowledged) {
					onRequestRiskAck();
					return;
				}
				enterBridgeMode();
				return;
			}
			exitBridgeMode();
		},
		[riskAcknowledged, onRequestRiskAck, enterBridgeMode, exitBridgeMode],
	);

	// info 风险门槛未确认：入口卡片（简报两态渲染之一）
	if (!riskAcknowledged) {
		return (
			<div className="ref-settings-bot-tip">
				<strong>{t('settings.bots.onebot.advancedEntry')}</strong>
				<p className="ref-settings-field-hint">{t('settings.bots.onebot.entryHint')}</p>
				<div className="ref-settings-bot-login-row">
					<button
						type="button"
						className="ref-settings-bot-modal-btn is-primary"
						onClick={onRequestRiskAck}
					>
						{t('settings.bots.onebot.advancedEntry')}
					</button>
				</div>
			</div>
		);
	}

	// info 风险已确认：模式切换行 + （桥接模式下的）配置表单与向导
	return (
		<div className="ref-settings-field">
			<span>{t('settings.bots.onebot.configTitle')}</span>
			<div className="ref-settings-git-field">
				<span className="ref-settings-git-label">{t('settings.bots.onebot.modeLabel')}</span>
				<div className="ref-settings-bot-segment">
					<button
						type="button"
						className={`ref-settings-bot-segment-btn ${!isBridgeMode ? 'is-active' : ''}`}
						onClick={() => handleModeChange('official')}
					>
						{t('settings.bots.onebot.modeOfficial')}
					</button>
					<button
						type="button"
						className={`ref-settings-bot-segment-btn ${isBridgeMode ? 'is-active' : ''}`}
						onClick={() => handleModeChange('bridge')}
					>
						{t('settings.bots.onebot.modeBridge')}
					</button>
				</div>
			</div>
			<p className="ref-settings-field-hint">{t('settings.bots.onebot.configHint')}</p>
			{isBridgeMode ? (
				<OneBotConfigFields t={t} onebot={onebot} onPatch={patchOnebot} />
			) : null}
		</div>
	);
}
