import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import {
	buildStreamingSrcDoc,
	clampWidgetHeight,
	isWidgetResizeMessage,
	readHostPalette,
	stripStreamingWidgetScripts,
	WIDGET_HEIGHT_APPLY_THRESHOLD_PX,
	WIDGET_HEIGHT_INITIAL,
	WIDGET_RESIZE_FLUSH_INTERVAL_MS,
	WIDGET_RESIZE_SETTLE_MS,
	type WidgetContentMessage,
	type WidgetThemeMessage,
} from './widgetBlockUtils';
import { subscribeThemeSurfaceChange } from '../../utils/themeChangeBus';

interface WidgetStreamingBlockProps {
	/** 流式累计围栏 body（模型输出原样，脚本由宿主剥离） */
	content: string;
}

/** 流式内容推送节流间隔（ms）：平衡渐进感与 innerHTML 重建开销 */
const STREAM_FLUSH_INTERVAL_MS = 200;

/** 读取宿主当前明暗主题（data-color-scheme 挂在 documentElement 上） */
function readHostTheme(): 'light' | 'dark' {
	return document.documentElement.getAttribute('data-color-scheme') === 'dark' ? 'dark' : 'light';
}

// info 容器：与最终 WidgetBlock 卡片壳视觉一致
const Wrapper = styled.div`
	margin: 8px 0;
	position: relative;
	background: var(--void-bg-1);
	border: 1px solid var(--void-border-soft);
	border-radius: ${Radius.Large};
	overflow: hidden;
`;

// info 流式沙箱 iframe：allow-scripts 且不含 allow-same-origin；高度由引导脚本上报自适应
const WidgetFrame = styled.iframe<{ $loaded: boolean; $height: number }>`
	display: block;
	width: 100%;
	border: none;
	background: transparent;
	transition: height 120ms ease;
	opacity: ${(props) => (props.$loaded ? 1 : 0)};
	height: ${(props) => props.$height}px;
`;

// info 首帧前遮罩：iframe 加载完成前占位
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
	animation: widget-stream-spin 0.8s linear infinite;

	@keyframes widget-stream-spin {
		to {
			transform: rotate(360deg);
		}
	}
`;

/**
 * dynamic-ui 围栏流式渐进渲染块：围栏未闭合时即挂载沙箱 iframe，
 * 宿主按节流把累计 body（剥离脚本）推送进 iframe 渐进上屏，
 * CSS 动效随 style/HTML 到达先行呈现；闭合后由完整 WidgetBlock 沙箱接管执行脚本。
 */
export const WidgetStreamingBlock = memo(function WidgetStreamingBlock({ content }: WidgetStreamingBlockProps) {
	// info 挂载实例 nonce：过滤跨组件 iframe 消息串扰
	const [nonce] = useState(() => `ws-${Math.random().toString(36).slice(2)}`);
	// info iframe 加载完成标记
	const [loaded, setLoaded] = useState(false);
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
	// info iframe 元素引用（主题/内容下发用）
	const frameRef = useRef<HTMLIFrameElement | null>(null);

	/** 应用一次高度上报：force=true 时忽略阈值，用于静默收敛最后一次微漂移 */
	const applyResizeHeight = useCallback((raw: number, force: boolean) => {
		const clamped = clampWidgetHeight(raw);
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
	// info 节流句柄：content 高频变化时合并为一次推送
	const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	// info 最新待推送内容（节流窗口内被覆盖）
	const pendingContentRef = useRef<string | null>(null);
	// info 上次实际下发内容：内容未变化时跳过 iframe 文档重建
	const lastPostedRef = useRef<string | null>(null);

	// info srcDoc 仅构建一次：内容经消息通道渐进推送，srcDoc 重建会导致 iframe 重载
	const srcDoc = useMemo(
		() => buildStreamingSrcDoc({ theme: readHostTheme(), nonce, palette: readHostPalette() }),
		[nonce]
	);

	// info iframe 重载（nonce 变化）时重置高度去抖簿记，让新文档首报绕过阈值校正
	useEffect(() => {
		hasAppliedResizeRef.current = false;
		skippedResizeDeltaRef.current = 0;
		latestResizeRef.current = null;
	}, [nonce]);

	// info iframe 就绪后向内推送累计内容（剥离脚本）
	const postContent = useCallback(
		(html: string) => {
			const win = frameRef.current?.contentWindow;
			if (!win) {
				return;
			}
			const message: WidgetContentMessage = {
				source: 'dynamic-ui-host',
				nonce,
				type: 'content',
				// info 流式阶段剥离脚本段（完整与未闭合 <script> 均移除），脚本只在闭合后由完整沙箱执行
				html: stripStreamingWidgetScripts(html),
			};
			win.postMessage(message, '*');
		},
		[nonce]
	);

	// info 向内下发主题与 IDE 色板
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

	// info 合帧下发：取最新暂存内容，与上次下发一致时跳帧
	const flushPending = useCallback(() => {
		const html = pendingContentRef.current;
		pendingContentRef.current = null;
		if (html === null || html === lastPostedRef.current) {
			return;
		}
		lastPostedRef.current = html;
		postContent(html);
	}, [postContent]);

	// info content 变化 → 节流合帧推送最新累计内容（流式未就绪时仅暂存，onLoad 后补推）
	useEffect(() => {
		pendingContentRef.current = content;
		if (!loaded) {
			return;
		}
		if (flushTimerRef.current !== null) {
			return;
		}
		flushTimerRef.current = setTimeout(() => {
			flushTimerRef.current = null;
			flushPending();
		}, STREAM_FLUSH_INTERVAL_MS);
	}, [content, loaded, flushPending]);

	// info 卸载时清理节流句柄
	useEffect(
		() => () => {
			if (flushTimerRef.current !== null) {
				clearTimeout(flushTimerRef.current);
			}
		},
		[]
	);

	// info iframe 高度上报监听：合帧去抖 + 阈值过滤微抖，避免流式期间触发宿主滚动拉锯
	useEffect(() => {
		const onMessage = (event: MessageEvent) => {
			if (isWidgetResizeMessage(event.data, nonce)) {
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
	}, [nonce, applyResizeHeight]);

	// info 宿主主题跟随：data-color-scheme / style / class 变化时同步 iframe（共享主题观察器）
	useEffect(() => {
		return subscribeThemeSurfaceChange(() => {
			postTheme(readHostTheme());
		});
	}, [postTheme]);

	// info iframe 加载完成：隐藏遮罩并补推当前累计内容与主题
	const onFrameLoad = useCallback(() => {
		setLoaded(true);
		flushPending();
		postTheme(readHostTheme());
	}, [flushPending, postTheme]);

	return (
		<Wrapper>
			<WidgetFrame
				ref={frameRef}
				$loaded={loaded}
				$height={height}
				sandbox="allow-scripts"
				title="dynamic-ui-widget-streaming"
				srcDoc={srcDoc}
				onLoad={onFrameLoad}
			/>
			{!loaded ? (
				<LoadingMask>
					<LoadingSpinner aria-hidden />
					正在生成可视化组件…
				</LoadingMask>
			) : null}
		</Wrapper>
	);
});
