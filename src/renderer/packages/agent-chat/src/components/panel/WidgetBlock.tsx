import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import {
	buildWidgetExternalHtml,
	buildWidgetSrcDoc,
	clampWidgetHeight,
	clampWidgetPrompt,
	isWidgetResizeMessage,
	isWidgetSendPromptMessage,
	readHostPalette,
	WIDGET_HEIGHT_APPLY_THRESHOLD_PX,
	WIDGET_HEIGHT_INITIAL,
	WIDGET_RESIZE_FLUSH_INTERVAL_MS,
	WIDGET_RESIZE_SETTLE_MS,
	type WidgetOverflowMessage,
	type WidgetReplayMessage,
	type WidgetThemeMessage,
} from './widgetBlockUtils';
import { subscribeThemeSurfaceChange } from '../../utils/themeChangeBus';
import { showStatusToast } from '../../utils/statusToastStore';
import { useI18nOptional } from '../../i18n';
import { useCreateTempFile, useOpenDesktopFile } from '../../apis/dynamicUiPreview';

interface WidgetBlockProps {
	/** dynamic-ui 围栏内容（完整 widget HTML） */
	content: string;
	/** widget 内 sendPrompt 追问回调：缺省时追问消息静默忽略 */
	onSendPrompt?: (prompt: string) => void;
}

/** 读取宿主当前明暗主题（data-color-scheme 挂在 documentElement 上） */
function readHostTheme(): 'light' | 'dark' {
	return document.documentElement.getAttribute('data-color-scheme') === 'dark' ? 'dark' : 'light';
}

// info 容器：只承载间距与圆角裁切，无背景无边框——widget 卡片视觉由模板 root 自带
// info（root 圆角 12px > wrapper 10px，双层壳会在四角月牙缝隙透出 wrapper 底色形成白边）
const Wrapper = styled.div`
	margin: 8px 0;
	position: relative;
	border-radius: ${Radius.XLarge};
	overflow: hidden;
	animation: widget-block-enter 200ms ease both;

	@media (prefers-reduced-motion: reduce) {
		animation: none;
	}

	@keyframes widget-block-enter {
		from {
			opacity: 0;
			transform: translateY(6px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
`;

// info 沙箱 iframe：allow-scripts 且不含 allow-same-origin，widget 无法触达宿主 DOM/存储
// info border-radius 继承卡片壳：iframe 自身边角与 wrapper 圆角一致，杜绝圆角缝隙白边
const WidgetFrame = styled.iframe<{ $loaded: boolean; $height: number }>`
	display: block;
	width: 100%;
	border: none;
	background: transparent;
	border-radius: inherit;
	transition: height 120ms ease;
	opacity: ${(props) => (props.$loaded ? 1 : 0)};
	height: ${(props) => props.$height}px;
`;

// info 超限提示条：内容高度超上限被夹取时展示，告知用户 widget 内部可滚动
const OverflowNotice = styled.div`
	padding: 6px 12px;
	font-size: ${FontSize.Small};
	color: var(--void-fg-2);
	border-top: 1px solid var(--void-border-soft);
	background: var(--void-bg-2);
`;

// info 加载遮罩：iframe onLoad 前占位，避免空白卡片闪烁
const LoadingMask = styled.div`
	position: absolute;
	inset: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	font-size: ${FontSize.Small};
	color: var(--void-fg-2);
	pointer-events: none;
`;

// info 加载指示圆点动画
const LoadingSpinner = styled.span`
	width: 14px;
	height: 14px;
	margin-right: 8px;
	border: 2px solid var(--void-border-soft);
	border-top-color: var(--void-fg-2);
	border-radius: 50%;
	animation: widget-block-spin 0.8s linear infinite;

	@keyframes widget-block-spin {
		to {
			transform: rotate(360deg);
		}
	}
`;

/**
 * dynamic-ui 围栏渲染块：把模型输出的 widget HTML 放进沙箱 iframe 执行。
 * 主题由宿主下发（data-widget-theme），高度由 iframe 内引导脚本上报自适应。
 */
export const WidgetBlock = memo(function WidgetBlock({ content, onSendPrompt }: WidgetBlockProps) {
	// info 挂载实例 nonce：过滤跨组件 iframe 消息串扰（沙箱内 origin 为 null 无法按域校验）
	const [nonce] = useState(() => `w-${Math.random().toString(36).slice(2)}`);
	// info 宿主当前主题（MutationObserver 跟随切换）
	const [theme, setTheme] = useState<'light' | 'dark'>(readHostTheme);
	// info 自适应高度（iframe 引导脚本上报）
	const [height, setHeight] = useState(WIDGET_HEIGHT_INITIAL);
	// info 高度上报合帧窗口内暂存的最新值（多次上报只应用一次）
	const pendingResizeRef = useRef<number | null>(null);
	// info 最近一次上报原始高度：静默收敛时强制应用，避免 1-3px 漂移永久不落地
	const latestResizeRef = useRef<number | null>(null);
	// info 高度上报合帧句柄
	const resizeFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	// info 高度上报静默收敛句柄
	const resizeSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	// info 是否已应用过首次上报（首次绕过应用阈值）
	const hasAppliedResizeRef = useRef(false);
	// info 被阈值跳过的累计高度漂移（px）：累计达阈值后一并应用
	const skippedResizeDeltaRef = useRef(0);

	/** 应用一次高度上报：force=true 时忽略阈值，用于静默收敛最后一次微漂移 */
	const applyResizeHeight = useCallback((raw: number, force: boolean) => {
		const clamped = clampWidgetHeight(raw);
		setOverflowed(raw > clamped);
		setHeight((prev) => {
			// info 静默收敛仅在确有未落地漂移时写一次，避免无意义重渲染
			if (force && Math.abs(skippedResizeDeltaRef.current) < 0.5) {
				return prev;
			}
			// info 首次上报绕过阈值：初始占位高度与真实高度接近时必须校正
			if (!hasAppliedResizeRef.current) {
				hasAppliedResizeRef.current = true;
				skippedResizeDeltaRef.current = 0;
				return clamped;
			}
			// info 累计漂移：单次差值小于阈值的缓慢变化累计达阈值后一并应用，避免内容被裁
			skippedResizeDeltaRef.current += clamped - prev;
			if (
				force ||
				Math.abs(skippedResizeDeltaRef.current) >= WIDGET_HEIGHT_APPLY_THRESHOLD_PX
			) {
				skippedResizeDeltaRef.current = 0;
				return clamped;
			}
			return prev;
		});
	}, []);
	// info iframe 加载完成标记（隐藏加载遮罩）
	const [loaded, setLoaded] = useState(false);
	// info 内容超限标记：上报高度被上限夹取时置位，恢复 iframe 内部滚动并展示提示
	const [overflowed, setOverflowed] = useState(false);
	// info 动效重播标记：iframe 首次进入视口后置位（防重复下发）
	const replaySentRef = useRef(false);
	// info iframe 元素引用（主题下发用）
	const frameRef = useRef<HTMLIFrameElement | null>(null);

	// info srcDoc 组装：仅依赖内容与 nonce；初始主题与 IDE 色板取构建时刻宿主值，运行期切换由消息通道下发
	const srcDoc = useMemo(
		() => buildWidgetSrcDoc({ html: content, theme: readHostTheme(), nonce, palette: readHostPalette() }),
		[content, nonce]
	);

	// info 内容变更会重建 srcDoc 并重载 iframe：重置去抖簿记，让新内容的首报绕过阈值校正
	useEffect(() => {
		hasAppliedResizeRef.current = false;
		skippedResizeDeltaRef.current = 0;
		latestResizeRef.current = null;
	}, [content, nonce]);

	// info 下发主题与 IDE 色板到 iframe（加载完成才可收消息；未加载时引导脚本已带初始值）
	const postTheme = useCallback(
		(next: 'light' | 'dark') => {
			const win = frameRef.current?.contentWindow;
			if (!win) {
				return;
			}
			const message: WidgetThemeMessage = {
				source: 'dynamic-ui-host',
				nonce,
				type: 'theme',
				theme: next,
				palette: readHostPalette(),
			};
			win.postMessage(message, '*');
		},
		[nonce]
	);

	// info iframe 消息监听：高度上报合帧去抖后夹取更新（阈值过滤微抖，避免聊天滚动拉锯）；追问上报收敛后回调宿主发送
	useEffect(() => {
		const onMessage = (event: MessageEvent) => {
			if (isWidgetResizeMessage(event.data, nonce)) {
				// info 合帧去抖：窗口内只保留最新上报，应用时按阈值过滤微抖
				pendingResizeRef.current = event.data.height;
				latestResizeRef.current = event.data.height;
				// info 静默收敛：停止上报后强制应用最后一次微漂移，避免底部 1-3px 被裁
				if (resizeSettleTimerRef.current !== null) {
					clearTimeout(resizeSettleTimerRef.current);
				}
				resizeSettleTimerRef.current = setTimeout(() => {
					resizeSettleTimerRef.current = null;
					const latest = latestResizeRef.current;
					if (latest != null) {
						applyResizeHeight(latest, true);
					}
				}, WIDGET_RESIZE_SETTLE_MS);
				if (resizeFlushTimerRef.current !== null) {
					return;
				}
				resizeFlushTimerRef.current = setTimeout(() => {
					resizeFlushTimerRef.current = null;
					const raw = pendingResizeRef.current;
					pendingResizeRef.current = null;
					if (raw != null) {
						applyResizeHeight(raw, false);
					}
				}, WIDGET_RESIZE_FLUSH_INTERVAL_MS);
				return;
			}
			if (onSendPrompt && isWidgetSendPromptMessage(event.data, nonce)) {
				onSendPrompt(clampWidgetPrompt(event.data.prompt));
			}
		};
		window.addEventListener('message', onMessage);
		return () => {
			window.removeEventListener('message', onMessage);
			if (resizeFlushTimerRef.current !== null) {
				clearTimeout(resizeFlushTimerRef.current);
				resizeFlushTimerRef.current = null;
			}
			if (resizeSettleTimerRef.current !== null) {
				clearTimeout(resizeSettleTimerRef.current);
				resizeSettleTimerRef.current = null;
			}
		};
	}, [nonce, onSendPrompt, applyResizeHeight]);

	// info 宿主主题跟随：data-color-scheme / style / class 变化时更新状态并同步 iframe（共享主题观察器）
	useEffect(() => {
		return subscribeThemeSurfaceChange(() => {
			const next = readHostTheme();
			setTheme(next);
			postTheme(next);
		});
	}, [postTheme]);

	// info 主题变化时若 iframe 已重载（内容更新重建），补发当前主题
	useEffect(() => {
		if (loaded) {
			postTheme(theme);
		}
	}, [loaded, theme, postTheme]);

	// info 超限下发：overflowed 置位时通知 iframe 放开 body 内部滚动（防超限内容被 overflow:hidden 裁死）
	useEffect(() => {
		const win = frameRef.current?.contentWindow;
		if (!loaded || !overflowed || !win) {
			return;
		}
		const message: WidgetOverflowMessage = { source: 'dynamic-ui-host', nonce, type: 'overflow' };
		win.postMessage(message, '*');
	}, [loaded, overflowed, nonce]);

	// info 可见性重播：iframe 挂载瞬间常处于视口外，动画时钟冻结/突进致用户必然错过；
	// IntersectionObserver 检测首次进入视口（已加载）后下发 replay，iframe 内 getAnimations 从头重播
	useEffect(() => {
		const frame = frameRef.current;
		// info jsdom 等测试环境无 IntersectionObserver，防御跳过（Electron 运行时恒存在）
		if (!frame || !loaded || typeof IntersectionObserver === 'undefined') {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				const visible = entries.some((entry) => entry.isIntersecting);
				if (!visible || replaySentRef.current) {
					return;
				}
				replaySentRef.current = true;
				const win = frame.contentWindow;
				if (!win) {
					return;
				}
				const message: WidgetReplayMessage = { source: 'dynamic-ui-host', nonce, type: 'replay' };
				win.postMessage(message, '*');
			},
			{ threshold: 0.1 }
		);
		observer.observe(frame);
		return () => observer.disconnect();
	}, [loaded, nonce]);

	// info iframe 加载完成回调：隐藏遮罩
	const onFrameLoad = useCallback(() => setLoaded(true), []);

	// info 可选 i18n：无 Provider 的测试环境回退中文文案
	const i18n = useI18nOptional();
	// info 外部查看进行中标记：禁用按钮防重复触发
	const [openingExternal, setOpeningExternal] = useState(false);
	// info 临时文件创建通道（取 fetch，忽略结果值与取消句柄）
	const [, createTempFile] = useCreateTempFile();
	// info 系统默认应用打开通道（取 fetch，忽略结果值与取消句柄）
	const [, openDesktopFile] = useOpenDesktopFile();

	// info 外部查看：组装独立文档 → 写临时 .html → 系统浏览器打开
	const handleOpenExternal = useCallback(async () => {
		if (openingExternal) {
			return;
		}
		setOpeningExternal(true);
		try {
			const html = buildWidgetExternalHtml({
				html: content,
				theme,
				palette: readHostPalette(),
			});
			const created = await createTempFile({
				data: {
					content: html,
					extension: '.html',
					fileName: `dynamic-ui-${Date.now()}`,
				},
			});
			const result = created?.data?.data;
			if (!result?.success || !result.filePath) {
				throw new Error(result?.error ?? i18n?.t('agent.widget.openExternalFailed', { reason: '' }) ?? '');
			}
			await openDesktopFile({ data: { path: result.filePath } });
			showStatusToast({
				message: i18n?.t('agent.widget.openExternalDone') ?? '已在浏览器中打开',
				tone: 'success',
			});
		} catch (error) {
			const reason = error instanceof Error ? error.message : '';
			showStatusToast({
				message:
					i18n?.t('agent.widget.openExternalFailed', { reason }) ??
					`打开失败：${reason}`,
				tone: 'error',
			});
		} finally {
			setOpeningExternal(false);
		}
	}, [openingExternal, content, theme, createTempFile, openDesktopFile, i18n]);

	// info 空围栏防御：无内容时不渲染空卡片
	if (!content.trim()) {
		return null;
	}

	return (
		<Wrapper className="ref-widget-block">
			<button
				type="button"
				className="ref-widget-external-btn"
				onClick={handleOpenExternal}
				disabled={openingExternal}
				title={
					openingExternal
						? i18n?.t('agent.widget.openingExternal') ?? '正在浏览器中打开…'
						: i18n?.t('agent.widget.openExternal') ?? '在浏览器中打开'
				}
				aria-label={
					openingExternal
						? i18n?.t('agent.widget.openingExternal') ?? '正在浏览器中打开…'
						: i18n?.t('agent.widget.openExternal') ?? '在浏览器中打开'
				}
				aria-busy={openingExternal}
			>
				{openingExternal ? (
					<span className="ref-widget-external-spinner" aria-hidden />
				) : (
					<svg
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth="2"
						strokeLinecap="round"
						strokeLinejoin="round"
						aria-hidden
					>
						<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
						<path d="M15 3h6v6" />
						<path d="M10 14 21 3" />
					</svg>
				)}
			</button>
			<WidgetFrame
				ref={frameRef}
				$loaded={loaded}
				$height={height}
				sandbox="allow-scripts"
				title="dynamic-ui-widget"
				srcDoc={srcDoc}
				onLoad={onFrameLoad}
			/>
			{!loaded ? (
				<LoadingMask>
					<LoadingSpinner aria-hidden />
					正在加载可视化组件…
				</LoadingMask>
			) : null}
			{overflowed ? <OverflowNotice>内容高度超出展示上限，可在卡片内滚动查看全部</OverflowNotice> : null}
		</Wrapper>
	);
});
