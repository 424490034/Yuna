import { memo } from 'react';
import { ExtensionsPane } from '../extensions/ExtensionsPane';

/** 扩展分节 props */
export interface EditorExtensionsSidebarSectionProps {
	/** shell 句柄（扩展安装/搜索通道） */
	shell: NonNullable<Window['yunaShell']> | undefined;
}

/** 扩展分节：扩展市场/已安装列表挂载 */
export const EditorExtensionsSidebarSection = memo(function EditorExtensionsSidebarSection({
	shell,
}: EditorExtensionsSidebarSectionProps) {
	return <ExtensionsPane shell={shell} />;
});
