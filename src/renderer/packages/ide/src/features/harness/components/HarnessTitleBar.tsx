/**
 * Harness 顶栏：品牌 + 首页/控制台/设置切换 + 窗框控制
 * 复用 IDE 共享类：ref-menubar（chrome 底色 + 双层阴影）+ ref-window-ctl-btn（Windows 标题栏惯例三键）
 */
import React, { useCallback, useMemo, useState } from 'react';
import {
	IconCloseSmall,
	IconWindowMaximize,
	IconWindowMinimize,
	IconWindowRestore,
} from '../../yuna/components/common/icons';
import type { HarnessRoute } from '../pages/route';

/** 顶栏 Props */
export interface HarnessTitleBarProps {
	/** 当前路由 */
	route: HarnessRoute;
	/** 切到首页 */
	onGoHome: () => void;
	/** 切到控制台 */
	onGoConsole: () => void;
	/** 切到设置页 */
	onGoSettings: () => void;
}

/** 读取 Harness 窗口桥接（非 Electron 环境返回 undefined） */
const readHarnessBridge = () => {
	if (typeof window === 'undefined') {
		return undefined;
	}
	return (window as unknown as { electron?: { harness?: ElectronHarnessBridge } }).electron?.harness;
};

/** Harness 窗口桥接最小形状 */
interface ElectronHarnessBridge {
	/** 最小化当前窗口 */
	minimizeCurrentWindow?: () => Promise<void>;
	/** 切换最大化，返回切换后是否最大化 */
	toggleMaximizeCurrentWindow?: () => Promise<boolean>;
	/** 关闭当前窗口 */
	closeCurrentWindow?: () => Promise<void>;
}

/** Harness 顶栏 */
export const HarnessTitleBar: React.FC<HarnessTitleBarProps> = ({
	route,
	onGoHome,
	onGoConsole,
	onGoSettings,
}) => {
	/** 桥接是否可用（浏览器环境不渲染窗控三键） */
	const bridgeAvailable = useMemo(() => Boolean(readHarnessBridge()), []);
	/** 当前是否最大化（图标随之切换） */
	const [maximized, setMaximized] = useState(false);

	/** 控制台是否处于激活态（设置页同属控制台体系） */
	const consoleActive = route.view === 'console';

	/** 点击控制台图标：进入控制台（已在诊断页则保持当前页） */
	const handleConsole = useCallback(() => {
		onGoConsole();
	}, [onGoConsole]);

	/** 最小化窗口 */
	const handleMinimize = useCallback(() => {
		void readHarnessBridge()?.minimizeCurrentWindow?.();
	}, []);

	/** 切换最大化 */
	const handleToggleMaximize = useCallback(() => {
		void readHarnessBridge()
			?.toggleMaximizeCurrentWindow?.()
			.then((next) => setMaximized(Boolean(next)))
			.catch(() => undefined);
	}, []);

	/** 关闭窗口 */
	const handleClose = useCallback(() => {
		void readHarnessBridge()?.closeCurrentWindow?.();
	}, []);

	// info ref-menubar 是三栏 grid（1fr auto 1fr）；本窗口无中央全局搜索，中栏隐藏即得「左品牌右动作」
	return (
		<header className="ref-menubar ref-menubar--agent">
			<div className="ref-menubar-left">
				<div className="harness-brand">
					<span className="mark" aria-hidden="true">H</span>
					<span className="name">Yuna Harness</span>
					<span className="sub">Super-agent</span>
				</div>
			</div>
			<div className="ref-menubar-center ref-menubar-center--hidden" />
			<div className="ref-menubar-right">
				<button
					type="button"
					className={!consoleActive ? 'ref-right-icon-tab is-active' : 'ref-right-icon-tab'}
					title="首页"
					aria-label="返回首页"
					aria-pressed={!consoleActive}
					onClick={onGoHome}
				>
					◱
				</button>
				<button
					type="button"
					className={consoleActive && route.page !== 'settings' ? 'ref-right-icon-tab is-active' : 'ref-right-icon-tab'}
					title="控制台"
					aria-label="打开控制台"
					aria-pressed={consoleActive && route.page !== 'settings'}
					onClick={handleConsole}
				>
					▦
				</button>
				<button
					type="button"
					className={route.view === 'console' && route.page === 'settings' ? 'ref-right-icon-tab is-active' : 'ref-right-icon-tab'}
					title="设置"
					aria-label="打开设置"
					aria-pressed={route.view === 'console' && route.page === 'settings'}
					onClick={onGoSettings}
				>
					⚙
				</button>
				{bridgeAvailable ? (
					<span className="harness-winctl">
						<button type="button" className="ref-right-icon-tab ref-window-ctl-btn" title="最小化" aria-label="最小化窗口" onClick={handleMinimize}>
							<IconWindowMinimize />
						</button>
						<button
							type="button"
							className="ref-right-icon-tab ref-window-ctl-btn"
							title={maximized ? '还原' : '最大化'}
							aria-label={maximized ? '还原窗口' : '最大化窗口'}
							onClick={handleToggleMaximize}
						>
							{maximized ? <IconWindowRestore /> : <IconWindowMaximize />}
						</button>
						<button type="button" className="ref-right-icon-tab ref-window-ctl-btn ref-window-ctl-btn--close" title="关闭" aria-label="关闭窗口" onClick={handleClose}>
							<IconCloseSmall />
						</button>
					</span>
				) : null}
			</div>
		</header>
	);
};
