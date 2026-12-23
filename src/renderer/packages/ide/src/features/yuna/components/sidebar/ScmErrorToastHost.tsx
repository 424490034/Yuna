/**
 * SCM 错误提示宿主：渲染当前 SCM 失败提示条并注册动作实现。
 * 挂载在工作区覆盖层（随窗口定位，不被其他窗口遮挡），文案与动作由 useScmErrorToast 统一裁决。
 */
import { useEffect } from 'react';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import {
	registerScmErrorToastHost,
	useScmErrorToast,
} from '../../../../../../agent-chat/src/hooks/useScmErrorToast';

/** 宿主入参 */
export interface ScmErrorToastHostProps {
	t: TFunction;
	/** 打开 Git 日志面板 */
	onOpenGitLog: () => void;
	/** 打开只读虚拟文档承载本次命令输出 */
	onOpenCommandOutput: (tabId: string, content: string, label: string) => void;
	/** 切换到源代码管理面板 */
	onOpenScm: () => void;
}

/** SCM 错误提示宿主组件 */
export const ScmErrorToastHost: React.FC<ScmErrorToastHostProps> = ({
	t,
	onOpenGitLog,
	onOpenCommandOutput,
	onOpenScm,
}) => {
	// info hook 动作名与宿主注入的 openCommandOutput 同名，取别名避免遮蔽后注册成自身递归
	const { toast, dismiss, runAction, openCommandOutput: runOpenCommandOutput } = useScmErrorToast();

	// info 挂载期间注册动作与文案实现；卸载即注销（避免持有已销毁窗口的回调）
	useEffect(
		() =>
			registerScmErrorToastHost(
				{ openGitLog: onOpenGitLog, openCommandOutput: onOpenCommandOutput, openScm: onOpenScm },
				(key) => t(key)
			),
		[t, onOpenGitLog, onOpenCommandOutput, onOpenScm]
	);

	if (!toast) {
		return null;
	}

	return (
		<div className={`ref-scm-error-toast ref-scm-error-toast--${toast.level}`} role="alert" data-testid="scm-error-toast">
			<span className="ref-scm-error-toast__text">{toast.text}</span>
			<div className="ref-scm-error-toast__actions">
				{toast.actions.includes('openScm') ? (
					<button type="button" className="ref-scm-error-toast__btn" onClick={() => runAction('openScm')}>
						{t('scm.errOpenScm')}
					</button>
				) : null}
				{toast.actions.includes('openGitLog') ? (
					<button type="button" className="ref-scm-error-toast__btn" onClick={() => runAction('openGitLog')}>
						{t('scm.errOpenGitLog')}
					</button>
				) : null}
				{toast.actions.includes('openCommandOutput') ? (
					<button type="button" className="ref-scm-error-toast__btn" onClick={runOpenCommandOutput} data-testid="scm-error-open-output">
						{t('scm.errShowCommandOutput')}
					</button>
				) : null}
				<button
					type="button"
					className="ref-scm-error-toast__close"
					aria-label={t('common.close')}
					onClick={dismiss}
				>
					×
				</button>
			</div>
		</div>
	);
};
