/**
 * extensionIcon — 扩展列表 48px 图标：市场条目 iconUrl / 本地条目清单 icon 字段。
 *
 * 数据策略：字段缺失降级为默认占位（UI 结构不变）。
 * 本地图标经 nodeServer 既有通道：extensions:pathInfo 探测 + extensions:fileContent
 * 读 base64 → data URL 渲染（不新增主进程路由）。
 */

import { useEffect, useState } from 'react';
import type { ExtRegistryItem } from '../../extensions/extensionsClient';
import { getExtensionIconDataUrl } from './extensionIconClient';

/** 组件 props */
interface ExtensionIconProps {
	/** 市场图标 URL（缺失降级占位） */
	iconUrl?: string | null;
	/** 本地条目（读清单 icon 字段） */
	local?: ExtRegistryItem | null;
	/** 展示名（占位首字母） */
	displayName: string;
}

/** 默认占位（官方 defaultIcon 语义：首字母圆形占位） */
function FallbackGlyph({ displayName }: { displayName: string }) {
	return (
		<span className="ref-extensions-icon-fallback" aria-hidden>
			{displayName.slice(0, 1).toUpperCase() || '?'}
		</span>
	);
}

/** 扩展图标（48px；加载失败/字段缺失降级占位） */
export function ExtensionIcon({ iconUrl, local, displayName }: ExtensionIconProps) {
	// 本地条目图标 data URL（挂载后解析清单 icon；失败静默降级占位）
	const [dataUrl, setDataUrl] = useState<string | null>(null);

	// 本地条目挂载后经既有 RPC 通道解析清单 icon（icon.png/icon.svg 常见名探测）
	useEffect(() => {
		if (!local) {
			return;
		}
		let cancelled = false;
		void getExtensionIconDataUrl(local.id)
			.then((url) => {
				if (!cancelled) {
					setDataUrl(url);
				}
			})
			.catch(() => {
				// 清单未声明 icon 或读取失败：降级占位
			});
		return () => {
			cancelled = true;
		};
	}, [local]);

	// 市场图标：直接 URL 渲染（onError 隐藏，占位兜底由下方分支补）
	if (iconUrl) {
		return (
			<img
				className="ref-extensions-icon"
				src={iconUrl}
				alt=""
				loading="lazy"
				onError={(e) => {
					(e.currentTarget as HTMLImageElement).style.display = 'none';
				}}
			/>
		);
	}
	// 本地图标 data URL 就绪：渲染
	if (dataUrl) {
		return <img className="ref-extensions-icon" src={dataUrl} alt="" loading="lazy" />;
	}
	return <FallbackGlyph displayName={displayName} />;
}
