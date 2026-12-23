import { useEffect, useRef, useState } from 'react';
import type { ThemeConfig } from 'antd';
import { buildAntdThemeConfig, readYunaAntdPalette } from './antdTheme';
import { subscribeThemeSurfaceChange } from '../../../../../agent-chat/src/utils/themeChangeBus';

/** antd 主题更新节流窗口（毫秒）：合并主题切换期间连续写入的 CSS 变量 */
export const ANTD_THEME_THROTTLE_MS = 80;

/** 主题快照：antd 配置 + 色板签名（签名用于跳过重复配置） */
type AntdThemeSnapshot = {
	/** 当前 antd 主题配置 */
	config: ThemeConfig;
	/** 色板签名，用于判断配置是否真实变化 */
	signature: string;
};

/** 读取当前 DOM 主题并生成快照 */
function readSnapshot(): AntdThemeSnapshot {
	const palette = readYunaAntdPalette();
	return {
		config: buildAntdThemeConfig(palette),
		signature: JSON.stringify(palette),
	};
}

/** 返回当前 antd 主题配置：同步首帧可取，后续跟随主题属性节流刷新并保证终态落地 */
export function useAntdThemeConfig(): ThemeConfig {
	// info 首帧同步读取主题，避免 ConfigProvider 空配置导致的首屏闪白
	const [snapshot, setSnapshot] = useState<AntdThemeSnapshot>(readSnapshot);
	// 已下发配置签名：签名一致时跳过 setState，消除重复主题应用
	const signatureRef = useRef(snapshot.signature);

	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | null = null;
		let lastAppliedAt = 0;

		// 读取最新 DOM 主题并下发；签名未变则跳过重复更新
		const flush = () => {
			timer = null;
			const next = readSnapshot();
			if (next.signature === signatureRef.current) {
				return;
			}
			signatureRef.current = next.signature;
			lastAppliedAt = Date.now();
			setSnapshot(next);
		};

		// 节流调度：窗口内只保留一次尾部执行，执行时读取最新 DOM 保证不丢最终状态
		const schedule = (delayMs: number) => {
			if (timer !== null) {
				return;
			}
			const sinceLast = Date.now() - lastAppliedAt;
			const wait = Math.max(delayMs, ANTD_THEME_THROTTLE_MS - sinceLast, 0);
			timer = setTimeout(flush, wait);
		};

		// info 挂载后补读一次：子级主题 effect 先于父级执行，初始快照可能早于 DOM 落地
		schedule(0);
		const unsubscribe = subscribeThemeSurfaceChange(() => schedule(ANTD_THEME_THROTTLE_MS));
		return () => {
			unsubscribe();
			if (timer !== null) {
				clearTimeout(timer);
			}
		};
	}, []);

	return snapshot.config;
}
