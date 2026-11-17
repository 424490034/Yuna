/**
 * SCM codicon 字形：码位取自仓库内置 codicon 字模（Version 1.15），
 * 字模由应用根的 CodiconFontGlobal 统一注入，样式类由 styles/index.css 提供。
 */

/** SCM 使用的 codicon 名称 */
export type ScmCodiconName =
	| 'add'
	| 'remove'
	| 'discard'
	| 'diff'
	| 'refresh'
	| 'check'
	| 'close'
	| 'ellipsis'
	| 'sync'
	| 'arrowUp'
	| 'chevronRight'
	| 'chevronDown'
	| 'repo'
	| 'cloudUpload'
	| 'eye'
	| 'eyeClosed'
	| 'sort'
	| 'gear'
	| 'collapseAll'
	| 'expandAll'
	| 'openChange'
	| 'openFile'
	| 'sparkle'
	| 'stop';

/** 各名称对应的字模码位（openChange/openFile 使用已验证的近似字形） */
const SCM_CODICON_CODES: Record<ScmCodiconName, number> = {
	// 加号
	add: 0xea60,
	// 减号
	remove: 0xeb3b,
	// 丢弃（垃圾桶）
	discard: 0xeae2,
	// 差异
	diff: 0xeae1,
	// 刷新
	refresh: 0xeb37,
	// 勾选
	check: 0xeab2,
	// 关闭
	close: 0xea76,
	// 省略号
	ellipsis: 0xea7c,
	// 同步
	sync: 0xea77,
	// 上箭头
	arrowUp: 0xeaa1,
	// 右箭头
	chevronRight: 0xeab6,
	// 下箭头
	chevronDown: 0xeab4,
	// 仓库
	repo: 0xea62,
	// 上传云端
	cloudUpload: 0xeac3,
	// 眼睛
	eye: 0xea70,
	// 闭眼
	eyeClosed: 0xeae7,
	// 排序优先级
	sort: 0xeb55,
	// 齿轮
	gear: 0xeaf8,
	// 全部折叠
	collapseAll: 0xeac5,
	// 全部展开
	expandAll: 0xeb95,
	// 打开更改（字模无 open-change，回落差异字形）
	openChange: 0xeae1,
	// 打开文件（字模无 open-file，回落 go-to-file）
	openFile: 0xea94,
	// 闪烁（生成）
	sparkle: 0xec10,
	// 停止（字模无 stop，回落 debug-stop）
	stop: 0xead7,
};

/** ScmCodicon 组件属性 */
export interface ScmCodiconProps {
	/** 图标名称 */
	name: ScmCodiconName;
	/** 附加类名（用于尺寸与旋转） */
	className?: string;
}

/**
 * 渲染 codicon 字形。
 * @param props 图标名称与附加类名
 */
export function ScmCodicon({ name, className }: ScmCodiconProps) {
	// 名称与类名拼接，基础类负责字体族
	const classes = className ? `ref-scmv-codicon ${className}` : 'ref-scmv-codicon';
	return (
		<span className={classes} aria-hidden>
			{String.fromCharCode(SCM_CODICON_CODES[name])}
		</span>
	);
}
