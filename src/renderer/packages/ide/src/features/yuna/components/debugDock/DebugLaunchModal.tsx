// info Dock launch/attach 配置弹窗：adapter/program/args/cwd/pid/port/host，提交走执行类 action
// info 弹窗容器由调用方注入（当前窗口作用域），未注入时内联渲染，绝不挂到 document.body

import { Form, Input, InputNumber, Select } from 'antd';
import { useCallback, useEffect, useMemo } from 'react';
import type { DapAdapterItem } from '../../../../../../agent-chat/src/apis/dap';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { EditorThemeModal } from '../../../../../../agent-chat/src/components/common/editorThemeModal.styles';
import { ModalBody } from './debugDock.styles';
import type { DapLaunchFormValues, DapLaunchMode } from './types';

/** 配置弹窗 props */
export interface DebugLaunchModalProps {
	/** 是否可见 */
	open: boolean;
	/** 模式 */
	mode: DapLaunchMode;
	/** 适配器清单 */
	adapters: DapAdapterItem[];
	/** 提交中 */
	submitting: boolean;
	/** 关闭回调 */
	onCancel: () => void;
	/** 提交回调 */
	onSubmit: (values: DapLaunchFormValues) => void;
	/** 弹窗挂载容器（当前窗口作用域） */
	getContainerNode?: () => HTMLElement;
}

/** launch/attach 配置弹窗 */
export function DebugLaunchModal(props: DebugLaunchModalProps) {
	const { open, mode, adapters, submitting, onCancel, onSubmit, getContainerNode } = props;
	const { t } = useI18n();
	// info 表单实例
	const [form] = Form.useForm<DapLaunchFormValues>();
	// info 每次打开重置表单，避免残留上一次输入
	useEffect(() => {
		if (open) form.resetFields();
	}, [open, mode, form]);

	// info 适配器下拉选项（不可用项标注并禁用）
	const adapterOptions = useMemo(
		() =>
			adapters.map((adapter) => ({
				label: adapter.available ? adapter.id : `${adapter.id} (${t('agent.debug.adapterUnavailable')})`,
				value: adapter.id,
				disabled: !adapter.available,
			})),
		[adapters, t],
	);
	// info 默认选择首个可用适配器
	const defaultAdapterId = useMemo(() => adapters.find((adapter) => adapter.available)?.id, [adapters]);

	// info 提交表单
	const handleFinish = useCallback(
		(values: DapLaunchFormValues) => {
			onSubmit(values);
		},
		[onSubmit],
	);

	return (
		<EditorThemeModal
			open={open}
			title={mode === 'launch' ? t('agent.debug.launchTitle') : t('agent.debug.attachTitle')}
			okText={mode === 'launch' ? t('agent.debug.launch') : t('agent.debug.attach')}
			cancelText={t('agent.debug.cancel')}
			confirmLoading={submitting}
			maskClosable={!submitting}
			onCancel={onCancel}
			onOk={() => form.submit()}
			getContainer={getContainerNode}
			destroyOnHidden
		>
			<ModalBody>
				<Form form={form} layout="vertical" onFinish={handleFinish} initialValues={{ adapter: defaultAdapterId }}>
					<Form.Item name="adapter" label={t('agent.debug.adapter')} rules={[{ required: true }]}>
						<Select
							options={adapterOptions}
							showSearch
							placeholder={t('agent.debug.adapterPlaceholder')}
							getPopupContainer={(node) => node.parentElement ?? node}
						/>
					</Form.Item>
					{mode === 'launch' ? (
						<>
							<Form.Item name="program" label={t('agent.debug.program')} rules={[{ required: true }]}>
								<Input placeholder={t('agent.debug.programPlaceholder')} />
							</Form.Item>
							<Form.Item name="args" label={t('agent.debug.args')}>
								<Input.TextArea rows={2} placeholder={t('agent.debug.argsPlaceholder')} />
							</Form.Item>
							<Form.Item name="cwd" label={t('agent.debug.cwd')}>
								<Input placeholder={t('agent.debug.cwdPlaceholder')} />
							</Form.Item>
						</>
					) : (
						<>
							<Form.Item name="pid" label={t('agent.debug.pid')}>
								<InputNumber min={1} precision={0} placeholder={t('agent.debug.pidPlaceholder')} />
							</Form.Item>
							<Form.Item name="port" label={t('agent.debug.port')}>
								<InputNumber min={1} max={65535} precision={0} placeholder={t('agent.debug.portPlaceholder')} />
							</Form.Item>
							<Form.Item name="host" label={t('agent.debug.host')}>
								<Input placeholder={t('agent.debug.hostPlaceholder')} />
							</Form.Item>
						</>
					)}
				</Form>
			</ModalBody>
		</EditorThemeModal>
	);
}
