// info 微信扫码登录弹窗：纯 UI 渲染层，会话逻辑在 useWechatScanSession
// info 挂载约定：createPortal 到窗口根容器 #root（禁挂 document.body，避免跨窗口遮挡问题）
import { type CSSProperties, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { BotIntegrationConfig } from '../../../types/botSettingsTypes';
import type { TFunction } from '../../../i18n';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { WechatVerifyCodeSection } from './WechatVerifyCodeSection';
import {
	cancelWechatScanSession,
	useWechatScanSession,
	type WechatScanStage,
} from './useWechatScanSession';

/** 弹窗入参 */
type WechatScanModalProps = {
	/** 翻译函数 */
	t: TFunction;
	/** 当前编辑中的机器人草稿 */
	draft: BotIntegrationConfig;
	/** 桌面端 invoke 句柄 */
	shell: NonNullable<Window['yunaShell']>;
	/** 关闭回调 */
	onClose: () => void;
	/** 扫码成功回调（携带已回填凭据的完整草稿） */
	onScanned: (next: BotIntegrationConfig) => void;
};

/** 平台品牌强调色（微信） */
const WECHAT_ACCENT = 'var(--void-bot-brand-wechat)';

/**
 * 扫码阶段 → 文案键（settings.bots.wechat.stage* 后缀）
 * @param stage 当前扫码阶段
 * @returns 文案键后缀
 */
function stageKeySuffix(stage: WechatScanStage): string {
	switch (stage) {
		case 'confirmed':
			return 'stageConfirmed';
		case 'already_connected':
			return 'stageAlreadyConnected';
		case 'cancelled':
			return 'stageCancelled';
		case 'expired':
			return 'stageExpired';
		case 'need_verifycode':
			return 'stageNeedVerifyCode';
		case 'verify_code_blocked':
			return 'stageVerifyBlocked';
		case 'redirecting':
			return 'stageRedirecting';
		case 'scanned':
			return 'stageScanned';
		default:
			return 'stageWaiting';
	}
}

/**
 * 微信扫码登录弹窗
 */
export function WechatScanModal({ t, draft, shell, onClose, onScanned }: WechatScanModalProps) {
	// info 扫码会话状态与动作（hook 封装启动/轮询/配对码/回填）
	const session = useWechatScanSession({ shell, draft, t, onScanned });

	// info 关闭时取消会话，避免后台空转
	const handleClose = useCallback(() => {
		if (session.sessionKey) {
			void cancelWechatScanSession(shell, session.sessionKey);
		}
		onClose();
	}, [session.sessionKey, shell, onClose]);

	// info Escape 键关闭（与面板其他弹窗一致）
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				handleClose();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [handleClose]);

	// info 当前阶段文案
	const stageText = t(`settings.bots.wechat.${stageKeySuffix(session.stage)}`);

	const modal = (
		<div className="ref-settings-bot-modal-backdrop" role="presentation" onClick={handleClose}>
			<div
				className="ref-settings-bot-modal"
				role="dialog"
				aria-modal="true"
				aria-label={t('settings.bots.wechat.scanTitle')}
				onClick={(event) => event.stopPropagation()}
				style={{ '--bot-accent': WECHAT_ACCENT } as CSSProperties}
			>
				<div className="ref-settings-bot-modal-head">
					<div className="ref-settings-bot-modal-head-main">
						<div>
							<div className="ref-settings-bot-modal-kicker">{t('settings.bots.wechat.scanKicker')}</div>
							<h3 className="ref-settings-bot-modal-title">{t('settings.bots.wechat.scanTitle')}</h3>
							<p className="ref-settings-bot-modal-subtitle">
								{t('settings.bots.wechat.scanSubtitle')}
							</p>
						</div>
					</div>
					<button type="button" className="ref-settings-bot-modal-close" onClick={handleClose}>
						{t('settings.bots.modal.close')}
					</button>
				</div>

				<div className="ref-settings-bot-modal-body">
					<section className="ref-settings-bot-section">
						<div className="ref-settings-bots-section-head">
							<div>
								<div className="ref-settings-bots-section-kicker">
									{t('settings.bots.wechat.scanKicker')}
								</div>
								<h5 className="ref-settings-bots-section-title">
									{t('settings.bots.wechat.scanStatusTitle')}
								</h5>
							</div>
						</div>
						<div className="ref-settings-bot-grid">
							<div className="ref-settings-field ref-settings-bot-scan">
								<span className="ref-settings-bot-scan-title">{stageText}</span>
								{session.qrDataUrl ? (
									<img
										className="ref-settings-bot-scan-qr"
										src={session.qrDataUrl}
										alt={t('settings.bots.wechat.qrAlt')}
										width={208}
										height={208}
									/>
								) : null}
								{/* info 服务端要求配对数字时展示输入框，否则登录无法继续 */}
								{session.stage === 'need_verifycode' ? (
									<WechatVerifyCodeSection
										t={t}
										verifyCode={session.verifyCode}
										onVerifyCodeChange={session.setVerifyCode}
										onSubmit={session.submitVerifyCode}
										verifyError={session.verifyError}
									/>
								) : null}
								{session.error ? (
									<p className="ref-settings-field-hint is-error">{session.error}</p>
								) : null}
								<p className="ref-settings-field-hint">{t('settings.bots.wechat.scanHint')}</p>
								<p className="ref-settings-field-hint">
									{t('settings.bots.wechat.mutexHint')}
								</p>
							</div>
						</div>
					</section>
				</div>

				<div className="ref-settings-bot-modal-foot">
					<button type="button" className="ref-settings-bot-modal-btn is-ghost" onClick={handleClose}>
						{t('common.cancel')}
					</button>
					<button
						type="button"
						className="ref-settings-bot-modal-btn is-primary"
						onClick={handleClose}
						disabled={session.stage !== 'confirmed' && session.stage !== 'already_connected'}
					>
						{t('settings.bots.wechat.scanDone')}
					</button>
				</div>
			</div>
		</div>
	);

	return typeof document !== 'undefined' ? createPortal(modal, getYunaRootPopupContainer()) : null;
}
