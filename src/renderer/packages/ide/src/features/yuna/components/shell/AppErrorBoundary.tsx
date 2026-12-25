import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = {
	children: ReactNode;
};

type State = {
	error: Error | null;
	componentStack: string | null;
	/** 重置确认阶段：idle 未点击 / confirm 已请求待确认 / pending 执行中 */
	resetState: 'idle' | 'pending' | 'done' | 'failed';
	/** resetState 的 confirm 扩展态：点击过重置但尚未二次确认 */
	resetConfirming: boolean;
	resetMessage: string | null;
	/** 错误页语言：zh 中文 / en 英文；读取失败回落 zh */
	locale: 'zh' | 'en';
};

type YunaShellLike = {
	invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
};

function getYunaShell(): YunaShellLike | null {
	const w = window as unknown as { yunaShell?: YunaShellLike };
	return w.yunaShell ?? null;
}

/** 错误页文案（中英双语；崩溃态不依赖 i18n Provider） */
const COPY = {
	zh: {
		title: 'Yuna 遇到了问题',
		msgBefore: '窗口初始化失败。这通常由工作区 ',
		msgCode: '.yuna/agent.json',
		msgAfter:
			' 等文件损坏导致。请先尝试重新加载；若仍然崩溃，可备份并重置该目录——重置只影响当前工作区的 .yuna/，全局设置与历史会话不受影响。',
		reload: '重新加载窗口',
		reset: '备份并重置 .yuna/',
		resetConfirmTitle: '确认重置当前工作区 .yuna/ ？',
		resetConfirmBody:
			'该操作会把当前工作区的 .yuna/ 目录整体备份后清空（项目级 agent 配置、本地草稿等将回到初始状态）。历史会话与全局设置不会被删除。备份完成后窗口需要重新加载。',
		resetConfirmYes: '确认重置',
		resetConfirmNo: '取消',
		resetting: '正在备份并重置…',
		ipcUnavailable: 'IPC 桥不可用，无法执行重置。',
		backedUp: '已备份到 {path}。重新加载窗口以继续。',
		noFolder: '未找到 .yuna 目录，重新加载窗口即可继续。',
		technical: '技术详情',
	},
	en: {
		title: 'Yuna ran into a problem',
		msgBefore:
			"The window failed to initialize. This is often caused by a corrupted file such as the workspace's ",
		msgCode: '.yuna/agent.json',
		msgAfter:
			'. Try reloading first; if it still crashes, back up and reset that folder — resetting only affects the workspace .yuna/ folder; global settings and session history are not affected.',
		reload: 'Reload window',
		reset: 'Back up & reset .yuna/',
		resetConfirmTitle: 'Reset this workspace\'s .yuna/ folder?',
		resetConfirmBody:
			'The .yuna/ folder of this workspace will be backed up and then cleared (project-level agent config and local drafts return to defaults). Session history and global settings are not deleted. Reload the window afterwards to continue.',
		resetConfirmYes: 'Reset now',
		resetConfirmNo: 'Cancel',
		resetting: 'Backing up and resetting…',
		ipcUnavailable: 'IPC bridge is unavailable; reset cannot run.',
		backedUp: 'Backed up to {path}. Reload to continue.',
		noFolder: 'No .yuna folder was found. Reload to continue.',
		technical: 'Technical details',
	},
} as const;

/** 文案模板填充（仅 {path} 一个占位） */
function formatCopy(template: string, path: string): string {
	return template.replace('{path}', path);
}

/**
 * 异步读取已保存语言设置：POST /ide/settings/rpc 失败或超时即保持中文缺省。
 * 错误页处于崩溃态，任何附加链路都必须有界且可失败。
 */
async function readSavedLocale(): Promise<'zh' | 'en'> {
	try {
		const controller = new AbortController();
		const timer = window.setTimeout(() => controller.abort(), 1500);
		// info 权威路由挂载在 /api 前缀下（与 setupAxios 基址同口径）
		const resp = await fetch('/api/ide/settings/rpc', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ action: 'get' }),
			signal: controller.signal,
		});
		window.clearTimeout(timer);
		const payload = (await resp.json()) as { settings?: { language?: unknown } } | null;
		return payload?.settings?.language === 'en' ? 'en' : 'zh';
	} catch {
		return 'zh';
	}
}

/**
 * 渲染进程根错误兜底：避免初始化时单点异常把整个窗口顶成黑屏。
 * 命中时显示故障页：重载、备份并重置当前工作区 .yuna/ 目录。
 */
export class AppErrorBoundary extends Component<Props, State> {
	state: State = {
		error: null,
		componentStack: null,
		resetState: 'idle',
		resetConfirming: false,
		resetMessage: null,
		locale: 'zh',
	};

	static getDerivedStateFromError(error: Error): Partial<State> {
		return { error };
	}

	componentDidCatch(error: Error, info: ErrorInfo): void {
		this.setState({ componentStack: info.componentStack ?? null });
		// info 语言按已保存设置异步刷新；失败回落中文（组件挂载即触发一次）
		void readSavedLocale().then((locale) => {
			// info setState 函数式更新的部分对象需完整字面量类型；英文以外一律保持 zh 缺省
			this.setState(locale === 'en' ? { locale: 'en' } : { locale: 'zh' });
		});
		console.error('[AppErrorBoundary] caught render error', error, info);
	}

	private handleReload = (): void => {
		window.location.reload();
	};

	/** 请求重置：进入二次确认态（破坏性操作防误触） */
	private handleResetRequest = (): void => {
		if (this.state.resetState === 'pending' || this.state.resetState === 'done') {
			return;
		}
		this.setState({ resetConfirming: true });
	};

	/** 取消重置确认 */
	private handleResetCancel = (): void => {
		this.setState({ resetConfirming: false });
	};

	/** 确认重置：执行备份并清空工作区 .yuna/ */
	private handleResetConfirmed = (): void => {
		this.setState({ resetConfirming: false });
		void this.handleResetAsync();
	};

	private handleResetAsync = async (): Promise<void> => {
		const shell = getYunaShell();
		if (!shell) {
			this.setState({ resetState: 'failed', resetMessage: COPY[this.state.locale].ipcUnavailable });
			return;
		}
		this.setState({ resetState: 'pending', resetMessage: null });
		try {
			const result = (await shell.invoke('workspaceAgent:resetYunaDir')) as
				| { ok: true; backupPath: string | null }
				| { ok: false; error: string };
			if (result.ok) {
				const copy = COPY[this.state.locale];
				this.setState({
					resetState: 'done',
					resetMessage: result.backupPath
						? formatCopy(copy.backedUp, result.backupPath)
						: copy.noFolder,
				});
			} else {
				this.setState({ resetState: 'failed', resetMessage: result.error });
			}
		} catch (e) {
			this.setState({ resetState: 'failed', resetMessage: (e as Error)?.message ?? String(e) });
		}
	};

	render(): ReactNode {
		const { error, componentStack, resetState, resetConfirming, resetMessage, locale } = this.state;
		if (!error) {
			return this.props.children;
		}
		const resetting = resetState === 'pending';
		const copy = COPY[locale];
		return (
			<div className="ref-app-error-boundary" role="alert">
				<div className="ref-app-error-boundary-card">
					<h1 className="ref-app-error-boundary-title">{copy.title}</h1>
					<p className="ref-app-error-boundary-msg">
						{copy.msgBefore}
						<code>{copy.msgCode}</code>
						{copy.msgAfter}
					</p>
					<div className="ref-app-error-boundary-actions">
						<button type="button" className="ref-app-error-boundary-btn" onClick={this.handleReload}>
							{copy.reload}
						</button>
						<button
							type="button"
							className="ref-app-error-boundary-btn"
							onClick={this.handleResetRequest}
							disabled={resetting || resetState === 'done'}
						>
							{resetting ? copy.resetting : copy.reset}
						</button>
					</div>
					{resetConfirming ? (
						<div className="ref-app-error-boundary-confirm" role="alertdialog" aria-label={copy.resetConfirmTitle}>
							<p className="ref-app-error-boundary-confirm-title">{copy.resetConfirmTitle}</p>
							<p className="ref-app-error-boundary-confirm-body">{copy.resetConfirmBody}</p>
							<div className="ref-app-error-boundary-confirm-actions">
								<button
									type="button"
									className="ref-app-error-boundary-btn is-danger"
									onClick={this.handleResetConfirmed}
								>
									{copy.resetConfirmYes}
								</button>
								<button type="button" className="ref-app-error-boundary-btn" onClick={this.handleResetCancel}>
									{copy.resetConfirmNo}
								</button>
							</div>
						</div>
					) : null}
					{resetMessage ? (
						<p
							className={`ref-app-error-boundary-status ${resetState === 'failed' ? 'is-error' : 'is-ok'}`}
						>
							{resetMessage}
						</p>
					) : null}
					<details className="ref-app-error-boundary-details">
						<summary>{copy.technical}</summary>
						<pre className="ref-app-error-boundary-pre">
							{error.name}: {error.message}
							{error.stack ? `\n\n${error.stack}` : ''}
							{componentStack ? `\n\nComponent stack:${componentStack}` : ''}
						</pre>
					</details>
				</div>
			</div>
		);
	}
}
