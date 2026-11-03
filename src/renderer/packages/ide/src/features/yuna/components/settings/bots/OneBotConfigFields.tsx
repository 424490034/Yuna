// info OneBot 桥接配置表单主体：8 个受控字段 + 四步接入向导 + 测试清单复制按钮（由区块组件挂载）
import { useCallback, useMemo } from 'react';
import type { OneBotBridgeConfig } from '../../../types/botSettingsTypes';
import type { TFunction } from '../../../i18n';
import { useAntdStatic } from '../codeCli/useAntdStatic';

/** 测试清单文档相对路径（复制后可在仓库 docs 下打开） */
const TEST_CHECKLIST_PATH = 'docs/渠道测试/渠道真实闭环测试清单.md';

/** OneBot 默认端口（与运行时 ONEBOT_DEFAULT_PORT 一致） */
const DEFAULT_ONEBOT_PORT = 6700;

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

	// info 端口输入：正整数否则回落 undefined（运行时按 6700 兜底）
	const handlePortChange = useCallback(
		(raw: string) => {
			const parsed = Number.parseInt(raw, 10);
			onPatch({ port: Number.isFinite(parsed) && parsed > 0 ? parsed : undefined });
		},
		[onPatch],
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

	return (
		<>
			<div className="ref-settings-bot-grid">
				<label className="ref-settings-field">
					<span>{t('settings.bots.onebot.field.port')}</span>
					<input
						type="number"
						min={1}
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
				<label className="ref-settings-field">
					<span>{t('settings.bots.onebot.field.ownerIds')}</span>
					<input
						type="text"
						value={(onebot.ownerIds ?? []).join(',')}
						onChange={(event) => onPatch({ ownerIds: listFromText(event.target.value) })}
						placeholder={t('settings.bots.onebot.field.listPlaceholder')}
					/>
				</label>
				<label className="ref-settings-field">
					<span>{t('settings.bots.onebot.field.adminIds')}</span>
					<input
						type="text"
						value={(onebot.adminIds ?? []).join(',')}
						onChange={(event) => onPatch({ adminIds: listFromText(event.target.value) })}
						placeholder={t('settings.bots.onebot.field.listPlaceholder')}
					/>
				</label>
			</div>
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
