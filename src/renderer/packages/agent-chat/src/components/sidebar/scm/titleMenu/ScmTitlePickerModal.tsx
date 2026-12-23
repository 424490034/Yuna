/**
 * SCM 标题动作选择器弹窗：分支、远端分支、标签、远程与工作树候选项。
 */

import { useEffect, useState } from 'react';
import { ConfigProvider, Select } from 'antd';
import { useI18n } from '../../../../i18n';
import { EditorThemeModal } from '../../../common/editorThemeModal.styles';
import { getYunaRootPopupContainer } from '../../../../utils/yunaPopupContainer';
import type { ScmTitlePickerOption } from './titleMenuTypes';

/** 弹窗按钮配置：关闭双汉字自动插入空格 */
const MODAL_BUTTON_CONFIG = { autoInsertSpace: false };

/** 选择器弹窗入参 */
export interface ScmTitlePickerModalProps {
	/** 是否展示 */
	open: boolean;
	/** 标题 */
	title: string;
	/** 候选项 */
	options: ScmTitlePickerOption[];
	/** 候选加载中 */
	loading: boolean;
	/** 动作进行中 */
	busy: boolean;
	/** 取消 */
	onCancel(): void;
	/** 选中值 */
	onSelect(value: string): void;
}

/** 选择器弹窗 */
export function ScmTitlePickerModal({ open, title, options, loading, busy, onCancel, onSelect }: ScmTitlePickerModalProps) {
	const { t } = useI18n();
	// 当前选中值
	const [value, setValue] = useState<string | undefined>(undefined);

	// 打开时重置选中值
	useEffect(() => {
		if (open) {
			setValue(undefined);
		}
	}, [open]);

	/** 确认选中项 */
	const submit = () => {
		if (value) {
			onSelect(value);
		}
	};

	return (
		<ConfigProvider button={MODAL_BUTTON_CONFIG}>
			<EditorThemeModal
				open={open}
				title={title}
				okText={t('scm.confirmOk')}
				cancelText={t('common.cancel')}
				confirmLoading={busy}
				okButtonProps={{ disabled: !value || loading }}
				zIndex={12000}
				onOk={submit}
				onCancel={onCancel}
			>
				<div className="ref-scmv-modal-field">
					<Select
						value={value}
						placeholder={t('scm.titleMenu.selectPlaceholder')}
						loading={loading}
						showSearch
						optionFilterProp="label"
						// info 下拉挂窗口根容器并抬高 zIndex：避免被弹窗遮罩盖住（默认挂 body）或被弹窗体压扁（挂父容器）
						getPopupContainer={getYunaRootPopupContainer}
						popupMatchSelectWidth={false}
						dropdownStyle={{ zIndex: 12100 }}
						options={options.map((option) => ({
							value: option.value,
							label: option.label,
							title: option.description,
						}))}
						notFoundContent={loading ? t('scm.titleMenu.loadingOptions') : t('scm.titleMenu.emptyOptions')}
						onChange={(next) => setValue(next)}
					/>
				</div>
			</EditorThemeModal>
		</ConfigProvider>
	);
}
