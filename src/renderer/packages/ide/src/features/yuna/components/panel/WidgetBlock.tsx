import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { Radius } from '../../../../styles/Radius';
import {
	buildWidgetSrcDoc,
	clampWidgetHeight,
	isWidgetResizeMessage,
	readHostPalette,
	WIDGET_HEIGHT_INITIAL,
	type WidgetThemeMessage,
} from './widgetBlockUtils';

interface WidgetBlockProps {
	/** dynamic-ui 围栏内容（完整 widget HTML） */
	content: string;
}

/** 读取宿主当前明暗主题（data-color-scheme 挂在 documentElement 上） */
function readHostTheme(): 'light' | 'dark' {
	return document.documentElement.getAttribute('data-color-scheme') === 'dark' ? 'dark' : 'light';
}

// info 容器：卡片壳，与代码块视觉一致（明暗主题经设计令牌自适应）
const Wrapper = styled.div`
	margin: 8px 0;
	position: relative;
	background: ${Color.CardBg};
	border: 1px solid ${Color.BorderColor};
	border-radius: ${Radius.Medium};
	overflow: hidden;
`;

// info 沙箱 iframe：allow-scripts 且不含 allow-same-origin，widget 无法触达宿主 DOM/存储
const WidgetFrame = styled.iframe<{ $loaded: boolean; $height: number }>`
	display: block;
	width: 100%;
	border: none;
	background: transparent;
	transition: height 120ms ease;
	opacity: ${(props) => (props.$loaded ? 1 : 0)};
	height: ${(props) => props.$height}px;
`;

// info 加载遮罩：iframe onLoad 前占位，避免空白卡片闪烁
const LoadingMask = styled.div`
	position: absolute;
	inset: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	font-size: ${FontSize.Small};
	color: ${Color.TextSecondary};
	pointer-events: none;
`;

// info 加载指示圆点动画
const LoadingSpinner = styled.span`
	width: 14px;
	height: 14px;
	margin-right: 8px;
	border: 2px solid ${Color.BorderColor};
	border-top-color: ${Color.TextSecondary};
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
export const WidgetBlock = memo(function WidgetBlock({ content }: WidgetBlockProps) {
	// info 挂载实例 nonce：过滤跨组件 iframe 消息串扰（沙箱内 origin 为 null 无法按域校验）
	const [nonce] = useState(() => `w-${Math.random().toString(36).slice(2)}`);
	// info 宿主当前主题（MutationObserver 跟随切换）
	const [theme, setTheme] = useState<'light' | 'dark'>(readHostTheme);
	// info 自适应高度（iframe 引导脚本上报）
	const [height, setHeight] = useState(WIDGET_HEIGHT_INITIAL);
	// info iframe 加载完成标记（隐藏加载遮罩）
	const [loaded, setLoaded] = useState(false);
	// info iframe 元素引用（主题下发用）
	const frameRef = useRef<HTMLIFrameElement | null>(null);

	// info srcDoc 组装：仅依赖内容与 nonce；初始主题与 IDE 色板取构建时刻宿主值，运行期切换由消息通道下发
	const srcDoc = useMemo(
		() => buildWidgetSrcDoc({ html: content, theme: readHostTheme(), nonce, palette: readHostPalette() }),
		[content, nonce]
	);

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

	// info iframe 高度上报监听：按 nonce 校验后夹取更新
	useEffect(() => {
		const onMessage = (event: MessageEvent) => {
			if (isWidgetResizeMessage(event.data, nonce)) {
				setHeight(clampWidgetHeight(event.data.height));
			}
		};
		window.addEventListener('message', onMessage);
		return () => window.removeEventListener('message', onMessage);
	}, [nonce]);

	// info 宿主主题跟随：data-color-scheme / style / class 变化时更新状态并同步 iframe（style/class 覆盖主题预设切换与 accent 内联覆盖；同明暗下的外观变化也重发色板）
	useEffect(() => {
		const observer = new MutationObserver(() => {
			const next = readHostTheme();
			setTheme(next);
			postTheme(next);
		});
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['data-color-scheme', 'style', 'class'],
		});
		return () => observer.disconnect();
	}, [postTheme]);

	// info 主题变化时若 iframe 已重载（内容更新重建），补发当前主题
	useEffect(() => {
		if (loaded) {
			postTheme(theme);
		}
	}, [loaded, theme, postTheme]);

	// info iframe 加载完成回调：隐藏遮罩
	const onFrameLoad = useCallback(() => setLoaded(true), []);

	// info 空围栏防御：无内容时不渲染空卡片
	if (!content.trim()) {
		return null;
	}

	return (
		<Wrapper>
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
		</Wrapper>
	);
});
