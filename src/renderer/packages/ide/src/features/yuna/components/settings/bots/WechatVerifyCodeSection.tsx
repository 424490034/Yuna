// info 微信扫码配对数字输入区（服务端要求时展示；提交走 settings:wechatBotSubmitVerifyCode 通道）
import { useCallback } from 'react';
import type { TFunction } from '../../../i18n';

/** 区块入参 */
type WechatVerifyCodeSectionProps = {
	/** 翻译函数 */
	t: TFunction;
	/** 当前输入的配对数字 */
	verifyCode: string;
	/** 输入变化回调 */
	onVerifyCodeChange: (next: string) => void;
	/** 提交按钮点击回调 */
	onSubmit: () => void;
	/** 提交失败提示（非空展示） */
	verifyError: string;
};

/**
 * 配对数字输入区：输入框 + 提交按钮 + 错误提示
 */
export function WechatVerifyCodeSection({
	t,
	verifyCode,
	onVerifyCodeChange,
	onSubmit,
	verifyError,
}: WechatVerifyCodeSectionProps) {
	// info 输入变化透传
	const handleChange = useCallback(
		(event: React.ChangeEvent<HTMLInputElement>) => {
			onVerifyCodeChange(event.target.value);
		},
		[onVerifyCodeChange],
	);

	return (
		<div className="ref-settings-bot-scan-verify">
			<p className="ref-settings-field-hint">{t('settings.bots.wechat.verifyHint')}</p>
			<div className="ref-settings-bot-scan-verify-row">
				<input
					type="text"
					inputMode="numeric"
					value={verifyCode}
					onChange={handleChange}
					placeholder={t('settings.bots.wechat.verifyPlaceholder')}
					aria-label={t('settings.bots.wechat.verifyLabel')}
					className="ref-settings-bot-scan-code"
				/>
				<button type="button" className="ref-settings-bot-modal-btn is-primary" onClick={onSubmit}>
					{t('settings.bots.wechat.verifySubmit')}
				</button>
			</div>
			{verifyError ? <p className="ref-settings-field-hint is-error">{verifyError}</p> : null}
		</div>
	);
}
