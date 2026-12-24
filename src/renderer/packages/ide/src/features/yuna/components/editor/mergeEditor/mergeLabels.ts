import type { TFunction } from '../../../../../../../agent-chat/src/i18n';

/** 由传入侧引用推导当前合并操作名称 */
export function operationFromRef(ref: string): string {
	if (ref.includes('MERGE_HEAD')) {
		return 'Merge';
	}
	if (ref.includes('CHERRY_PICK_HEAD')) {
		return 'Cherry-pick';
	}
	if (ref.includes('REVERT_HEAD')) {
		return 'Revert';
	}
	if (ref.includes('REBASE_HEAD')) {
		return 'Rebase';
	}
	return '';
}

/** 将操作名称转换为当前语言文案 */
export function operationLabel(operation: string, t: TFunction): string {
	if (operation === 'Merge') {
		return t('scm.state.merging');
	}
	if (operation === 'Rebase') {
		return t('scm.state.rebasing');
	}
	if (operation === 'Cherry-pick') {
		return t('scm.state.cherryPicking');
	}
	if (operation === 'Revert') {
		return t('scm.state.reverting');
	}
	return operation;
}
