// info OneBot 桥接配置表单主体：受控字段 + 语音/归档/治理/审批分组 + 四步接入向导
import { useCallback, useMemo } from 'react';
import type { OneBotBridgeConfig } from '../../../types/botSettingsTypes';
import type { TFunction } from '../../../i18n';
import { useAntdStatic } from '../codeCli/useAntdStatic';
import { OneBotFeatureFields } from './OneBotFeatureFields';

/** 测试清单文档相对路径（复制后可在仓库 docs 下打开） */
const TEST_CHECKLIST_PATH = 'docs/渠道测试/渠道真实闭环测试清单.md';

/** OneBot 默认端口（与运行时 ONEBOT_DEFAULT_PORT 一致） */
const DEFAULT_ONEBOT_PORT = 6700;

/** 默认语音合成文本上限（与运行时 ONEBOT_DEFAULT_VOICE_MAX_CHARS 一致） */
const DEFAULT_VOICE_MAX_CHARS = 200;

/** 默认安静时段开始时刻 */
const DEFAULT_QUIET_START = '23:00';

/** 默认安静时段结束时刻 */
const DEFAULT_QUIET_END = '08:00';

/** 表单入参 */
type OneBotConfigFieldsProps = {
	/** 翻译函数 */
	t: TFunction;
	/** 当前桥接配置切片（受控读写源） */
	onebot: OneBotBridgeConfig;
	/** 切片局部补丁回写 */
	onPatch: (patch: Partial<OneBotBridgeConfig>) => void;
};

/**
 * 逗号分隔文本 → 字符串数组（兼容中英文逗号，去除空白项）
 */
function listFromText(raw: string): string[] {
	return raw
		.split(/[,，]/)
		.map((item) => item.trim())
		.filter((item) => item !== '');
}

/**
 * OneBot 桥接配置表单：字段全部受控接 draft.onebot，向导与清单按钮随表单展示
 */
export function OneBotConfigFields({ t, onebot, onPatch }: OneBotConfigFieldsProps) {
	// info 上下文化 message 句柄（复制提示）
	const { message } = useAntdStatic();

	// info 端口输入：仅接受 1024-65535，否则回退 undefined（运行时按 6700 兜底）
	const handlePortChange = useCallback(
		(raw: string) => {
			const parsed = Number.parseInt(raw, 10);
			onPatch({
				port:
					Number.isFinite(parsed) && parsed >= 1024 && parsed <= 65535 ? parsed : undefined,
			});
		},
		[onPatch],
	);

	// info 语音文本上限：仅接受正整数，非法回退 undefined（运行时按 200 兜底）
	const handleVoiceMaxCharsChange = useCallback(
		(raw: string) => {
			const parsed = Number.parseInt(raw, 10);
			onPatch({
				voiceMaxChars:
					Number.isFinite(parsed) && parsed > 0 ? parsed : undefined,
			});
		},
		[onPatch],
	);

	// info 安静时段区间补丁（合并现有值，避免丢字段）
	const patchQuietRange = useCallback(
		(patch: Partial<NonNullable<OneBotBridgeConfig['quietHoursRange']>>) => {
			const current = onebot.quietHoursRange ?? {
				start: DEFAULT_QUIET_START,
				end: DEFAULT_QUIET_END,
				weekdaysOnly: false,
			};
			onPatch({ quietHoursRange: { ...current, ...patch } });
		},
		[onebot.quietHoursRange, onPatch],
	);

	// info 复制测试清单路径到剪贴板并提示（实机打开资源管理器的替代交互）
	const handleCopyChecklist = useCallback(() => {
		void navigator.clipboard
			.writeText(TEST_CHECKLIST_PATH)
			.then(() => message.success(t('settings.bots.onebot.clipboard.copied')))
			.catch(() => message.error(t('settings.bots.onebot.clipboard.failed')));
	}, [message, t]);

	// info 向导四步文案（第三步插值当前端口，缺省 6700）
	const guideSteps = useMemo(
		() => [
			t('settings.bots.onebot.guide.step1'),
			t('settings.bots.onebot.guide.step2'),
			t('settings.bots.onebot.guide.step3', { port: onebot.port ?? DEFAULT_ONEBOT_PORT }),
			t('settings.bots.onebot.guide.step4'),
		],
		[t, onebot.port],
	);

	// info 当前安静时段区间（缺省回落默认值）
	const quietRange = onebot.quietHoursRange ?? {
		start: DEFAULT_QUIET_START,
		end: DEFAULT_QUIET_END,
		weekdaysOnly: false,
	};

	return (
		<>
			<div className="ref-settings-bot-grid">
				<label className="ref-settings-field">
					<span>{t('settings.bots.onebot.field.port')}</span>
					<input
						type="number"
						min={1024}
						max={65535}
						value={onebot.port ?? ''}
						onChange={(event) => handlePortChange(event.target.value)}
						placeholder={String(DEFAULT_ONEBOT_PORT)}
					/>
				</label>
				<label className="ref-settings-field">
					<span>{t('settings.bots.onebot.field.accessToken')}</span>
					<input
						type="password"
						value={onebot.accessToken ?? ''}
						onChange={(event) => onPatch({ accessToken: event.target.value })}
						autoComplete="off"
					/>
				</label>
				<label className="ref-settings-field">
					<span>{t('settings.bots.onebot.field.allowUsers')}</span>
					<input
						type="text"
						value={(onebot.allowUsers ?? []).join(',')}
						onChange={(event) => onPatch({ allowUsers: listFromText(event.target.value) })}
						placeholder={t('settings.bots.onebot.field.listPlaceholder')}
					/>
					<p className="ref-settings-field-hint">{t('settings.bots.onebot.field.allowListHint')}</p>
				</label>
				<label className="ref-settings-field">
					<span>{t('settings.bots.onebot.field.allowGroups')}</span>
					<input
						type="text"
						value={(onebot.allowGroups ?? []).join(',')}
						onChange={(event) => onPatch({ allowGroups: listFromText(event.target.value) })}
						placeholder={t('settings.bots.onebot.field.listPlaceholder')}
					/>
					<p className="ref-settings-field-hint">{t('settings.bots.onebot.field.allowListHint')}</p>
				</label>
				<label className="ref-settings-bot-inline-check">
					<input
						type="checkbox"
						checked={onebot.replyOnlyWhenMentioned !== false}
						onChange={(event) => onPatch({ replyOnlyWhenMentioned: event.target.checked })}
					/>
					<span>{t('settings.bots.onebot.field.replyOnlyWhenMentioned')}</span>
				</label>
				<label className="ref-settings-field">
					<span>{t('settings.bots.onebot.field.mentionAliases')}</span>
					<input
						type="text"
						value={(onebot.mentionAliases ?? []).join(',')}
						onChange={(event) => onPatch({ mentionAliases: listFromText(event.target.value) })}
						placeholder={t('settings.bots.onebot.field.listPlaceholder')}
					/>
				</label>
			</div>

			<div className="ref-settings-bot-platform-stack">
				{/* info 语音分组：入站转写与本地 TTS 回复 */}
				<div className="ref-settings-bot-preference-card">
					<div className="ref-settings-bot-preference-copy">
						<strong>{t('settings.bots.onebot.group.voice')}</strong>
						<p>{t('settings.bots.onebot.group.voiceDesc')}</p>
					</div>
					<div className="ref-settings-bot-grid">
						<label className="ref-settings-bot-inline-check">
							<input
								type="checkbox"
								checked={onebot.voiceInputEnabled === true}
								onChange={(event) => onPatch({ voiceInputEnabled: event.target.checked })}
							/>
							<span>{t('settings.bots.onebot.field.voiceInputEnabled')}</span>
						</label>
						<label className="ref-settings-bot-inline-check">
							<input
								type="checkbox"
								checked={onebot.voiceOutputEnabled === true}
								onChange={(event) => onPatch({ voiceOutputEnabled: event.target.checked })}
							/>
							<span>{t('settings.bots.onebot.field.voiceOutputEnabled')}</span>
						</label>
						<label className="ref-settings-field">
							<span>{t('settings.bots.onebot.field.voiceModel')}</span>
							<div className="ref-settings-bot-segment">
								<button
									type="button"
									className={`ref-settings-bot-segment-btn ${onebot.voiceModel === 'kokoro' || !onebot.voiceModel ? 'is-active' : ''}`}
									onClick={() => onPatch({ voiceModel: 'kokoro' })}
								>
									<span>{t('settings.bots.onebot.field.voiceModelKokoro')}</span>
								</button>
								<button
									type="button"
									className={`ref-settings-bot-segment-btn ${onebot.voiceModel === 'mms-en' ? 'is-active' : ''}`}
									onClick={() => onPatch({ voiceModel: 'mms-en' })}
								>
									<span>{t('settings.bots.onebot.field.voiceModelMmsEn')}</span>
								</button>
							</div>
						</label>
						<label className="ref-settings-field">
							<span>{t('settings.bots.onebot.field.voiceName')}</span>
							<input
								type="text"
								value={onebot.voiceName ?? ''}
								onChange={(event) => onPatch({ voiceName: event.target.value })}
								placeholder={t('settings.bots.onebot.field.voiceNamePlaceholder')}
							/>
						</label>
						<label className="ref-settings-field">
							<span>{t('settings.bots.onebot.field.voiceMaxChars')}</span>
							<input
								type="number"
								min={1}
								value={onebot.voiceMaxChars ?? ''}
								onChange={(event) => handleVoiceMaxCharsChange(event.target.value)}
								placeholder={String(DEFAULT_VOICE_MAX_CHARS)}
							/>
						</label>
					</div>
				</div>

				{/* info 归档分组：历史归档、/找 检索与防撤回回显 */}
				<div className="ref-settings-bot-preference-card">
					<div className="ref-settings-bot-preference-copy">
						<strong>{t('settings.bots.onebot.group.archive')}</strong>
						<p>{t('settings.bots.onebot.group.archiveDesc')}</p>
					</div>
					<div className="ref-settings-bot-grid">
						<label className="ref-settings-bot-inline-check">
							<input
								type="checkbox"
								checked={onebot.historyArchiveEnabled !== false}
								onChange={(event) => onPatch({ historyArchiveEnabled: event.target.checked })}
							/>
							<span>{t('settings.bots.onebot.field.historyArchiveEnabled')}</span>
						</label>
						<label className="ref-settings-bot-inline-check">
							<input
								type="checkbox"
								checked={onebot.historySearchEnabled === true}
								onChange={(event) => onPatch({ historySearchEnabled: event.target.checked })}
							/>
							<span>{t('settings.bots.onebot.field.historySearchEnabled')}</span>
						</label>
						<label className="ref-settings-bot-inline-check">
							<input
								type="checkbox"
								checked={onebot.antiRecallEnabled !== false}
								onChange={(event) => onPatch({ antiRecallEnabled: event.target.checked })}
							/>
							<span>{t('settings.bots.onebot.field.antiRecallEnabled')}</span>
						</label>
					</div>
				</div>

				{/* info 治理分组：敏感词、刷屏拦截与安静时段 */}
				<div className="ref-settings-bot-preference-card">
					<div className="ref-settings-bot-preference-copy">
						<strong>{t('settings.bots.onebot.group.governance')}</strong>
						<p>{t('settings.bots.onebot.group.governanceDesc')}</p>
					</div>
					<div className="ref-settings-bot-grid">
						<label className="ref-settings-bot-inline-check">
							<input
								type="checkbox"
								checked={onebot.spamGuardEnabled === true}
								onChange={(event) => onPatch({ spamGuardEnabled: event.target.checked })}
							/>
							<span>{t('settings.bots.onebot.field.spamGuardEnabled')}</span>
						</label>
						<label className="ref-settings-bot-inline-check">
							<input
								type="checkbox"
								checked={onebot.quietHoursEnabled === true}
								onChange={(event) => onPatch({ quietHoursEnabled: event.target.checked })}
							/>
							<span>{t('settings.bots.onebot.field.quietHoursEnabled')}</span>
						</label>
						<label className="ref-settings-field">
							<span>{t('settings.bots.onebot.field.sensitiveWords')}</span>
							<input
								type="text"
								value={(onebot.sensitiveWords ?? []).join(',')}
								onChange={(event) => onPatch({ sensitiveWords: listFromText(event.target.value) })}
								placeholder={t('settings.bots.onebot.field.listPlaceholder')}
							/>
						</label>
						<label className="ref-settings-field">
							<span>{t('settings.bots.onebot.field.quietHoursMode')}</span>
							<div className="ref-settings-bot-segment">
								<button
									type="button"
									className={`ref-settings-bot-segment-btn ${onebot.quietHoursMode !== 'silent' ? 'is-active' : ''}`}
									onClick={() => onPatch({ quietHoursMode: 'notice' })}
								>
									<span>{t('settings.bots.onebot.field.quietHoursModeNotice')}</span>
								</button>
								<button
									type="button"
									className={`ref-settings-bot-segment-btn ${onebot.quietHoursMode === 'silent' ? 'is-active' : ''}`}
									onClick={() => onPatch({ quietHoursMode: 'silent' })}
								>
									<span>{t('settings.bots.onebot.field.quietHoursModeSilent')}</span>
								</button>
							</div>
						</label>
						<label className="ref-settings-field">
							<span>{t('settings.bots.onebot.field.quietHoursStart')}</span>
							<input
								type="time"
								value={quietRange.start}
								onChange={(event) => patchQuietRange({ start: event.target.value })}
							/>
						</label>
						<label className="ref-settings-field">
							<span>{t('settings.bots.onebot.field.quietHoursEnd')}</span>
							<input
								type="time"
								value={quietRange.end}
								onChange={(event) => patchQuietRange({ end: event.target.value })}
							/>
						</label>
						<label className="ref-settings-bot-inline-check">
							<input
								type="checkbox"
								checked={quietRange.weekdaysOnly}
								onChange={(event) => patchQuietRange({ weekdaysOnly: event.target.checked })}
							/>
							<span>{t('settings.bots.onebot.field.quietHoursWeekdaysOnly')}</span>
						</label>
					</div>
				</div>

				{/* info 审批分组：审批/提问转发与超管/管理员角色（C2 已接线） */}
				<div className="ref-settings-bot-preference-card">
					<div className="ref-settings-bot-preference-copy">
						<strong>{t('settings.bots.onebot.group.approval')}</strong>
						<p>{t('settings.bots.onebot.group.approvalDesc')}</p>
					</div>
					<div className="ref-settings-bot-grid">
						<label className="ref-settings-bot-inline-check">
							<input
								type="checkbox"
								checked={onebot.approvalRelayEnabled === true}
								onChange={(event) => onPatch({ approvalRelayEnabled: event.target.checked })}
							/>
							<span>{t('settings.bots.onebot.field.approvalRelayEnabled')}</span>
						</label>
						<label className="ref-settings-field">
							<span>{t('settings.bots.field.ownerIds')}</span>
							<input
								type="text"
								value={(onebot.ownerIds ?? []).join(',')}
								onChange={(event) => onPatch({ ownerIds: listFromText(event.target.value) })}
								placeholder={t('settings.bots.onebot.field.listPlaceholder')}
							/>
						</label>
						<label className="ref-settings-field">
							<span>{t('settings.bots.field.adminIds')}</span>
							<input
								type="text"
								value={(onebot.adminIds ?? []).join(',')}
								onChange={(event) => onPatch({ adminIds: listFromText(event.target.value) })}
								placeholder={t('settings.bots.onebot.field.listPlaceholder')}
							/>
						</label>
						<p className="ref-settings-field-hint">
							{t('settings.bots.hint.commandRoles')}
						</p>
					</div>
				</div>
			</div>

			<OneBotFeatureFields t={t} onebot={onebot} onPatch={onPatch} />

			<div className="ref-settings-bot-tip">
				<strong>{t('settings.bots.onebot.guide.title')}</strong>
				<ol className="ref-settings-onebot-guide">
					{guideSteps.map((step, index) => (
						<li key={`${index}-${step}`}>
							<span className="ref-settings-onebot-guide-step">{index + 1}</span>
							<span>{step}</span>
						</li>
					))}
				</ol>
				<div className="ref-settings-bot-login-row">
					<button type="button" className="ref-settings-bot-chip-btn" onClick={handleCopyChecklist}>
						{t('settings.bots.onebot.guide.openTestChecklist')}
					</button>
				</div>
			</div>
		</>
	);
}
