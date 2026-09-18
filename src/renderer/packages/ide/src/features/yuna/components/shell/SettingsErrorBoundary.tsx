import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react';

type Props = {
	/** 兜底文案（由调用方经 i18n 传入） */
	message: string;
	/** 重试按钮文案（由调用方经 i18n 传入） */
	retryLabel: string;
	children: ReactNode;
};

type State = {
	/** 命中的异常（null 表示正常渲染子树） */
	error: Error | null;
	/** 重试代数：递增强制重挂载子树，规避复用可能已损坏的状态 */
	nonce: number;
};

/**
 * 设置页子树错误兜底：捕获渲染与副作用（passive effect）中的偶发异常，
 * 将「整页崩溃」降级为「设置浮层内可重试恢复」。
 * 典型场景：设置页 Activity 子树重连时，antd Modal（@rc-component/dialog）
 * motion 回调重放命中上游竞态（contentRef 句柄缺 focus 方法）。
 */
export class SettingsErrorBoundary extends Component<Props, State> {
	state: State = { error: null, nonce: 0 };

	/** 渲染阶段异常进入兜底分支 */
	static getDerivedStateFromError(error: Error): Partial<State> {
		return { error };
	}

	/** 记录异常详情（含组件栈）便于排查 */
	componentDidCatch(error: Error, info: ErrorInfo): void {
		console.error('[SettingsErrorBoundary] 设置页子树异常已兜底', error, info);
	}

	/** 重试：清空错误并以新代数重挂载子树 */
	private handleRetry = (): void => {
		this.setState((prev) => ({ error: null, nonce: prev.nonce + 1 }));
	};

	render(): ReactNode {
		const { error, nonce } = this.state;
		if (error) {
			return (
				<div className="ref-settings-crash-fallback" role="alert">
					<p className="ref-settings-crash-fallback-text">{this.props.message}</p>
					<button type="button" className="ref-settings-crash-fallback-retry" onClick={this.handleRetry}>
						{this.props.retryLabel}
					</button>
				</div>
			);
		}
		// info key 挂 Fragment：重试时强制整子树重挂载（不加 DOM 节点）
		return <Fragment key={nonce}>{this.props.children}</Fragment>;
	}
}
