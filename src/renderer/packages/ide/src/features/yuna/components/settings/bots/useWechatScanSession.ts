// info 微信扫码会话 hook：封装 wechatBotRpc 四通道（启动/轮询/配对码提交/取消）
import { useCallback, useEffect, useState } from 'react';
import type { BotIntegrationConfig } from '../../../types/botSettingsTypes';
import type { TFunction } from '../../../i18n';

/** 扫码会话阶段（与主进程 wechatBotRpc 返回值对应） */
export type WechatScanStage =
	| 'waiting'
	| 'scanned'
	| 'confirmed'
	| 'expired'
	| 'cancelled'
	| 'need_verifycode'
	| 'verify_code_blocked'
	| 'redirecting'
	| 'already_connected'
	| 'idle';

/** 扫码成功后后端回传的凭据 */
type WechatCredentials = {
	botId: string;
	botToken: string;
	baseUrl: string;
	userId: string;
};

/** hook 入参 */
type UseWechatScanSessionParams = {
	/** 桌面端 invoke 句柄 */
	shell: NonNullable<Window['yunaShell']>;
	/** 当前编辑中的机器人草稿（凭据回填来源键） */
	draft: BotIntegrationConfig;
	/** 翻译函数 */
	t: TFunction;
	/** 扫码成功回调（携带已回填凭据的完整草稿） */
	onScanned: (next: BotIntegrationConfig) => void;
};

/** hook 返回值（弹窗渲染所需全部状态与动作） */
type WechatScanSession = {
	/** 扫码会话键 */
	sessionKey: string;
	/** 二维码图片 dataURL */
	qrDataUrl: string;
	/** 当前扫码阶段 */
	stage: WechatScanStage;
	/** 启动扫码失败提示 */
	error: string;
	/** 手机端配对数字输入 */
	verifyCode: string;
	/** 配对数字输入回调 */
	setVerifyCode: (next: string) => void;
	/** 配对数字提交失败提示 */
	verifyError: string;
	/** 提交配对数字 */
	submitVerifyCode: () => void;
};

/**
 * 微信扫码会话：挂载即启动扫码，轮询推进阶段，成功后回填凭据
 */
export function useWechatScanSession({ shell, draft, t, onScanned }: UseWechatScanSessionParams): WechatScanSession {
	// info 扫码会话键（startScan 返回，轮询/取消凭据）
	const [sessionKey, setSessionKey] = useState('');
	// info 二维码图片 dataURL（服务端下发的 PNG 渲染结果）
	const [qrDataUrl, setQrDataUrl] = useState('');
	// info 当前扫码阶段
	const [stage, setStage] = useState<WechatScanStage>('waiting');
	// info 启动扫码失败提示
	const [error, setError] = useState('');
	// info 手机端配对数字输入
	const [verifyCode, setVerifyCode] = useState('');
	// info 配对数字提交失败提示
	const [verifyError, setVerifyError] = useState('');

	// info 提交手机端显示的配对数字（服务端要求时出现输入框）
	const submitVerifyCode = useCallback(() => {
		if (!sessionKey) {
			return;
		}
		void (async () => {
			try {
				const r = (await shell.invoke('settings:wechatBotSubmitVerifyCode', {
					sessionKey,
					verifyCode,
				})) as { ok?: boolean; message?: string };
				if (r?.ok) {
					setVerifyError('');
					setStage('waiting');
				} else {
					setVerifyError(r?.message ?? t('settings.bots.wechat.verifyInvalid'));
				}
			} catch {
				setVerifyError(t('settings.bots.wechat.verifyFailed'));
			}
		})();
	}, [sessionKey, verifyCode, shell, t]);

	// info 启动扫码会话（服务端取二维码并渲染为 PNG dataURL）
	useEffect(() => {
		let cancelled = false;
		void (async () => {
			try {
				const r = (await shell.invoke('settings:wechatBotStartScan', {
					integrationId: draft.id,
				})) as { ok?: boolean; sessionKey?: string; qrDataUrl?: string; message?: string };
				if (cancelled) return;
				if (r?.ok && r.sessionKey && r.qrDataUrl) {
					setSessionKey(r.sessionKey);
					setQrDataUrl(r.qrDataUrl);
				} else {
					setError(r?.message ?? t('settings.bots.wechat.scanFailed'));
					setStage('idle');
				}
			} catch (e) {
				if (!cancelled) {
					setError(e instanceof Error ? e.message : t('settings.bots.wechat.scanFailed'));
					setStage('idle');
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [draft.id, shell, t]);

	// info 轮询扫码状态（confirmed 时一次性消费凭据并回填草稿）
	useEffect(() => {
		if (!sessionKey) {
			return;
		}
		const timer = window.setInterval(() => {
			void (async () => {
				try {
					const r = (await shell.invoke('settings:wechatBotPollStatus', { sessionKey })) as {
						ok?: boolean;
						stage?: WechatScanStage;
						qrDataUrl?: string;
						credentials?: WechatCredentials;
					};
					if (r?.stage === 'confirmed' && r.credentials) {
						window.clearInterval(timer);
						setStage('confirmed');
						onScanned({
							...draft,
							wechat: {
								...(draft.wechat ?? {}),
								botToken: r.credentials.botToken,
								baseUrl: r.credentials.baseUrl,
								userId: r.credentials.userId,
								botId: r.credentials.botId,
							},
						});
						return;
					}
					if (r?.qrDataUrl && r.qrDataUrl !== qrDataUrl) {
						setQrDataUrl(r.qrDataUrl);
					}
					// info 已绑定本实例：无需重新扫码，直接按已登录处理
					if (r?.stage === 'already_connected') {
						window.clearInterval(timer);
						setStage('already_connected');
						return;
					}
					if (r?.stage && r.stage !== 'confirmed') {
						setStage(r.stage);
					}
					if (r?.stage === 'cancelled' || r?.stage === 'idle' || r?.stage === 'expired') {
						window.clearInterval(timer);
						setStage(r.stage === 'expired' ? 'expired' : 'cancelled');
					}
				} catch {
					// info 单次轮询失败静默重试
				}
			})();
		}, 1_200);
		return () => window.clearInterval(timer);
	}, [sessionKey, shell, draft, onScanned, qrDataUrl, t]);

	return { sessionKey, qrDataUrl, stage, error, verifyCode, setVerifyCode, verifyError, submitVerifyCode };
}

/**
 * 取消进行中的扫码会话（弹窗关闭时调用，避免后台空转）
 */
export async function cancelWechatScanSession(
	shell: NonNullable<Window['yunaShell']>,
	sessionKey: string,
): Promise<void> {
	await shell.invoke('settings:wechatBotCancelScan', { sessionKey }).catch(() => undefined);
}
