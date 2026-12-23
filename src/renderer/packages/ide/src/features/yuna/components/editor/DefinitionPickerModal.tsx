/**
 * DefinitionPickerModal — 多定义候选选择弹窗。
 *
 * 仅在 Monaco peek 选择器不可用时兜底：列出全部定义位置，键盘可聚焦、鼠标可点；
 * 取消只关闭弹窗，不触发任何跳转。
 */
import { useCallback } from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { EditorThemeModal } from '../../../../../../agent-chat/src/components/common/editorThemeModal.styles';
import type { DefinitionChoice } from '../../../../../../agent-chat/src/components/editor/lspDefinitionNavigation';

/** 候选选择弹窗参数 */
interface DefinitionPickerModalProps {
	/** 是否可见 */
	open: boolean;
	/** 候选列表（已去重排序） */
	items: DefinitionChoice[];
	/** 选中候选并跳转 */
	onPick: (item: DefinitionChoice) => void;
	/** 取消（仅关闭，不跳转） */
	onCancel: () => void;
}

/** 取相对路径末段作为展示文件名 */
function baseName(rel: string): string {
	const parts = rel.replace(/\\/g, '/').split('/');
	return parts[parts.length - 1] || rel;
}

/** 多定义候选选择弹窗 */
export function DefinitionPickerModal({ open, items, onPick, onCancel }: DefinitionPickerModalProps) {
	const { t } = useI18n();
	/** 标题同时作为列表无障碍名称 */
	const title = t('editor.definitionPickerTitle');
	/** 选中动作：回调父层负责跳转 */
	const handlePick = useCallback(
		(item: DefinitionChoice) => {
			onPick(item);
		},
		[onPick]
	);
	return (
		<EditorThemeModal
			open={open}
			title={title}
			width={520}
			className="ref-definition-choice-modal"
			keyboard
			onCancel={onCancel}
			footer={null}
		>
			<div className="ref-definition-choice-body">
				<div className="ref-definition-choice-list" role="listbox" aria-label={title}>
					{items.map((item, index) => (
						<button
							key={`${item.rootKey}:${item.rel}:${item.line}`}
							type="button"
							className="ref-definition-choice-item"
							role="option"
							aria-selected={false}
							autoFocus={index === 0}
							onClick={() => handlePick(item)}
						>
							<span className="ref-definition-choice-name">{baseName(item.rel)}</span>
							<span className="ref-definition-choice-path" title={item.rel}>
								{item.rel}
							</span>
							<span className="ref-definition-choice-line">{item.line}</span>
						</button>
					))}
				</div>
			</div>
		</EditorThemeModal>
	);
}
