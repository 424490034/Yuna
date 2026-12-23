/**
 * ExtensionCodicon — 扩展视图 codicon 字形（字模复用资源管理器注入的 yuna-codicon）。
 */

/** 扩展视图使用的 codicon 名称 */
export type ExtensionCodiconName = 'gear' | 'cloudDownload' | 'starFull' | 'verified' | 'check' | 'sort' | 'ellipsis' | 'close';

/** 各名称对应字模码位（官方 codiconsLibrary 原值） */
const EXTENSION_CODICON_CODES: Record<ExtensionCodiconName, number> = {
	// 齿轮
	gear: 0xeaf8,
	// 云下载
	cloudDownload: 0xeac2,
	// 满星
	starFull: 0xeb59,
	// 认证发布者蓝勾
	verified: 0xeb77,
	// 勾选
	check: 0xeab2,
	// 排序
	sort: 0xeb55,
	// 省略号
	ellipsis: 0xea7c,
	// 关闭
	close: 0xea76,
};

/** 组件 props */
export interface ExtensionCodiconProps {
	/** 图标名称 */
	name: ExtensionCodiconName;
	/** 附加类名 */
	className?: string;
}

/** 渲染 codicon 字形 */
export function ExtensionCodicon({ name, className }: ExtensionCodiconProps) {
	const classes = className ? `ref-ext-codicon ${className}` : 'ref-ext-codicon';
	return (
		<span className={classes} aria-hidden>
			{String.fromCharCode(EXTENSION_CODICON_CODES[name])}
		</span>
	);
}
