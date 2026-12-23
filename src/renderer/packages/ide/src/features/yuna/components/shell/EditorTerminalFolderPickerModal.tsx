import { useI18n } from '../../../../../../agent-chat/src/i18n';
import type { YunaFolder } from '../../../../../../agent-chat/src/utils/workspaceFolders';
import { EditorThemeModal } from '../../../../../../agent-chat/src/components/common/editorThemeModal.styles';

type Props = {
	/** 弹窗可见 */
	open: boolean;
	/** 可选 folder 列表（主项目 + 参考项目；exists=false 的失联项不展示） */
	folders: YunaFolder[];
	/** 选中 folder（以该目录为 cwd 创建终端） */
	onPick: (folder: YunaFolder) => void;
	/** 取消：仅关闭弹窗，不创建终端 */
	onCancel: () => void;
};

/**
 * editor 集成终端新建时的工作区文件夹选择弹窗（多根工作区行为：
 * 多根工作区新建终端时让用户选择在哪个文件夹打开）。
 * 经 EditorThemeModal 挂载到当前窗口根容器并注入主题变量，避免被其他窗口遮挡。
 */
export function EditorTerminalFolderPickerModal({ open, folders, onPick, onCancel }: Props) {
	const { t } = useI18n();
	// info 失联目录无法作为终端 cwd，选择列表不展示
	const visible = folders.filter((f) => f.exists !== false);
	return (
		<EditorThemeModal
			open={open}
			title={t('app.terminalFolderPickerTitle')}
			width={420}
			className="ref-terminal-folder-picker-modal"
			keyboard
			maskClosable={false}
			// info 挂到窗口根容器后 z-index 取编辑器内弹窗一致值，避免被设置浮层/提示层遮挡
			zIndex={12000}
			onCancel={onCancel}
			footer={null}
		>
			<div className="ref-terminal-folder-picker-body">
				<p className="ref-terminal-folder-picker-sub">{t('app.terminalFolderPickerSub')}</p>
				<div className="ref-terminal-folder-picker-list" role="listbox" aria-label={t('app.terminalFolderPickerTitle')}>
					{visible.map((folder) => (
						<button
							key={folder.rootKey}
							type="button"
							className="ref-terminal-folder-picker-item"
							role="option"
							aria-selected={false}
							onClick={() => onPick(folder)}
						>
							<span className="ref-terminal-folder-picker-item-name">{folder.name}</span>
							<span className="ref-terminal-folder-picker-item-path" title={folder.absPath}>
								{folder.absPath}
							</span>
							{folder.kind === 'main' ? (
								<span className="ref-terminal-folder-picker-item-badge">{t('app.terminalFolderPickerMainBadge')}</span>
							) : null}
						</button>
					))}
				</div>
			</div>
		</EditorThemeModal>
	);
}
