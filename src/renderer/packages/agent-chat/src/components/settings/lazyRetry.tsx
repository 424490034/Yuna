/**
 * 设置页域共享的「可重试动态加载」组件工厂。
 * 背景：React.lazy 会把 rejected promise 缓存在组件类型上，动态 import 一旦失败
 * （典型：vite dev 依赖重优化期间旧模块图瞬时失效），错误边界「重试」重挂载子树后
 * 依旧抛同一错误，用户只能整页刷新，且刷新若仍处于重优化窗口会再次失败。
 * 本工厂改为「挂载时才发起动态 import + 失败退避重试」：
 * - 首次进入自动重试多次，覆盖重优化完成前的短暂窗口；
 * - 多次仍失败时抛给错误边界兜底，用户点「重试」→ 子树重挂载 → 重新发起加载，天然可恢复。
 */
import { useEffect, useState, type ComponentType } from 'react';
import { SettingsPanelSkeleton } from './SettingsPanelSkeleton';

/** 加载状态 */
interface LazyRetryState<C> {
	status: 'loading' | 'ready' | 'error';
	component?: C;
	error?: unknown;
}

/** 失败退避重试间隔（毫秒；0 表示立即重试） */
const RETRY_DELAYS_MS = [0, 800, 2000] as const;

/**
 * 创建带重试语义的懒加载组件。
 * 入参与 React.lazy 保持一致：模块工厂 + 组件选择器（避免泛型上下文与对象字面量联合推断问题）。
 */
export function createLazyRetry<M, P extends object>(
	importer: () => Promise<M>,
	pick: (module: M) => ComponentType<P>,
): ComponentType<P> {
	return function LazyRetry(props: P) {
		const [state, setState] = useState<LazyRetryState<ComponentType<P>>>({ status: 'loading' });
		useEffect(() => {
			let alive = true;
			const load = async (): Promise<void> => {
				let lastError: unknown = new Error('动态模块未发起加载');
				for (const delay of RETRY_DELAYS_MS) {
					if (delay > 0) {
						await new Promise((resolve) => setTimeout(resolve, delay));
					}
					try {
						const component = pick(await importer());
						if (alive) {
							setState({ status: 'ready', component });
						}
						return;
					} catch (err) {
						lastError = err;
					}
				}
				if (alive) {
					setState({ status: 'error', error: lastError });
				}
			};
			void load();
			return () => {
				alive = false;
			};
		}, []);
		if (state.status === 'error') {
			throw state.error;
		}
		if (state.status === 'loading' || !state.component) {
			return <SettingsPanelSkeleton />;
		}
		const Component = state.component;
		return <Component {...props} />;
	};
}
