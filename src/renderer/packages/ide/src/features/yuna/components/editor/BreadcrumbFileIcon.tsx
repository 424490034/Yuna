/**
 * BreadcrumbFileIcon — 面包屑文件/目录图标：复用资源管理器 Seti/codicon 字模链路。
 */

import { ExplorerFileIcon } from '../../../../../../agent-chat/src/explorer/fileIcons';

/** 组件 props */
interface BreadcrumbFileIconProps {
	/** 文件/目录名（按扩展名匹配 Seti 图标） */
	name: string;
	/** 是否目录 */
	isDirectory: boolean;
}

/** 面包屑文件/目录图标（缩至 14px 与 22px 行高匹配） */
export function BreadcrumbFileIcon({ name, isDirectory }: BreadcrumbFileIconProps) {
	return (
		<span className="ref-editor-bc-fileicon" aria-hidden>
			<ExplorerFileIcon fileName={name} isDirectory={isDirectory} />
		</span>
	);
}
