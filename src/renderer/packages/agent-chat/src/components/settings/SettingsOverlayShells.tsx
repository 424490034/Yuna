/**
 * 设置页统一弹层壳：Drawer / Modal / Confirm。
 * 统一挂载窗口根、套用 ref-builtin-drawer 主题类、并注册进设置页 Esc 栈，
 * 保证「第一次 Esc 只关最上层弹层、再次才关设置页」。
 */
import type { ReactNode } from 'react';
import { Drawer, Modal } from 'antd';
import type { DrawerProps, ModalProps } from 'antd';
import { useSettingsOverlayEscape } from './settingsOverlayStack';
import { getYunaRootPopupContainer } from '../../utils/yunaPopupContainer';

/**
 * 解析设置页弹层挂载容器：优先窗口根 #root（与既有抽屉一致）；
 * 在无窗口根的非应用宿主（如单元测试）下回退 document.body，避免直接抛错。
 */
function resolveSettingsOverlayContainer(): HTMLElement {
	try {
		return getYunaRootPopupContainer();
	} catch {
		return document.body;
	}
}

/** 抽屉壳入参：open / onClose 为受控必填，其余透传 antd Drawer */
export interface SettingsOverlayDrawerProps extends Omit<DrawerProps, 'onClose' | 'open'> {
	/** 是否打开 */
	open: boolean;
	/** 关闭回调 */
	onClose: () => void;
	/** 抽屉内容 */
	children: ReactNode;
}

/**
 * 设置页统一抽屉壳。
 * 默认叠加 ref-builtin-drawer 主题、挂载窗口根、销毁隐藏内容，并注册 Esc 栈。
 */
export function SettingsOverlayDrawer(props: SettingsOverlayDrawerProps) {
	const { open, onClose, children, rootClassName, getContainer, destroyOnHidden = true, ...rest } = props;
	// info 接入设置页 Esc 栈：作为栈顶时优先关闭本抽屉
	useSettingsOverlayEscape(open, onClose);
	// info 合并内置主题类，保持与内置工具抽屉一致的 yuna 外观
	const mergedRootClassName = rootClassName ? `ref-builtin-drawer ${rootClassName}` : 'ref-builtin-drawer';
	return (
		<Drawer
			{...rest}
			open={open}
			onClose={onClose}
			destroyOnHidden={destroyOnHidden}
			rootClassName={mergedRootClassName}
			getContainer={getContainer ?? resolveSettingsOverlayContainer}
		>
			{children}
		</Drawer>
	);
}

/** 弹窗壳入参：open / onClose 为受控必填，其余透传 antd Modal */
export interface SettingsOverlayModalProps extends Omit<ModalProps, 'onCancel' | 'open'> {
	/** 是否打开 */
	open: boolean;
	/** 关闭回调（遮罩 / Esc / 取消均走此回调） */
	onClose: () => void;
	/** 弹窗内容 */
	children?: ReactNode;
}

/**
 * 设置页统一弹窗壳。
 * 默认挂载窗口根、销毁隐藏内容、居中，并注册 Esc 栈。
 */
export function SettingsOverlayModal(props: SettingsOverlayModalProps) {
	const { open, onClose, children, getContainer, destroyOnHidden = true, ...rest } = props;
	// info 接入设置页 Esc 栈：作为栈顶时优先关闭本弹窗
	useSettingsOverlayEscape(open, onClose);
	return (
		<Modal
			{...rest}
			open={open}
			onCancel={onClose}
			destroyOnHidden={destroyOnHidden}
			centered
			getContainer={getContainer ?? resolveSettingsOverlayContainer}
		>
			{children}
		</Modal>
	);
}

/** 确认框入参 */
export interface SettingsOverlayConfirmOptions {
	/** 标题 */
	title: ReactNode;
	/** 正文 */
	content?: ReactNode;
	/** 确认按钮文案（缺省走 antd 本地化） */
	okText?: string;
	/** 取消按钮文案（缺省走 antd 本地化） */
	cancelText?: string;
	/** 是否危险操作（确认按钮标红） */
	danger?: boolean;
	/** 确认回调 */
	onOk?: () => void | Promise<void>;
	/** 取消/关闭回调（Esc、点取消、点遮罩均触发） */
	onCancel?: () => void;
}

/**
 * 设置页统一确认框（替代 window.confirm / 裸 Modal.confirm）。
 * 挂载窗口根，Esc 由 antd 自身消费，不会连带关闭设置页。
 */
export function settingsOverlayConfirm(options: SettingsOverlayConfirmOptions) {
	return Modal.confirm({
		title: options.title,
		content: options.content,
		okText: options.okText,
		cancelText: options.cancelText,
		okButtonProps: options.danger ? { danger: true } : undefined,
		onOk: options.onOk,
		onCancel: options.onCancel,
		centered: true,
		getContainer: resolveSettingsOverlayContainer,
	});
}
