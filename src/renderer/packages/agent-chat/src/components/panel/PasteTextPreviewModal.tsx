// 粘贴文本预览浮层：VS Code 风格虚拟粘贴附件 chip 的点击查看面（只读全文 + 复制）
import { useCallback } from 'react';
import { Button } from 'antd';
import { EditorThemeModal } from '../common/editorThemeModal.styles';
import type { TFunction } from '../../i18n';

/** 粘贴附件预览载荷（与 composer paste segment 同形状） */
export type PasteTextPreview = {
	name: string;
	text: string;
	lines: number;
};

type Props = {
	/** 当前预览（null 时不渲染） */
	preview: PasteTextPreview | null;
	t: TFunction;
	onClose: () => void;
	/** 复制成功提示（走宿主 toast/flash 通道；缺省无提示） */
	onNotify?: (msg: string) => void;
};

/** 粘贴文本预览浮层：全文只读展示，支持一键复制；Esc/关闭按钮/遮罩均关闭 */
export function PasteTextPreviewModal({ preview, t, onClose, onNotify }: Props) {
	const copyAll = useCallback(async () => {
		if (!preview) {
			return;
		}
		try {
			await navigator.clipboard.writeText(preview.text);
			onNotify?.(t('composer.pastePreviewCopied'));
		} catch {
			/* 剪贴板权限被拒时静默（预览仍可读） */
		}
	}, [preview, onNotify, t]);

	return (
		<EditorThemeModal
			open={preview !== null}
			title={preview ? `${preview.name} · ${preview.lines === 1 ? t('composer.pasteOneLine') : t('composer.pasteNLines', { n: String(preview.lines) })}` : t('composer.pastePreviewTitle')}
			zIndex={12000}
			destroyOnHidden
			footer={
				<>
					<Button type="primary" disabled={!preview} onClick={() => void copyAll()}>
						{t('composer.pastePreviewCopy')}
					</Button>
					<Button onClick={onClose}>{t('common.close')}</Button>
				</>
			}
			onCancel={onClose}
		>
			<pre className="ref-paste-preview-body">{preview?.text ?? ''}</pre>
		</EditorThemeModal>
	);
}
