/**
 * DefinitionPickerModal 单测：列出全部候选、点击跳转、取消无副作用。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { DefinitionPickerModal } from '../DefinitionPickerModal';
import type { DefinitionChoice } from '../../../../../../../agent-chat/src/components/editor/lspDefinitionNavigation';

/** 测试候选 */
const ITEMS: DefinitionChoice[] = [
	{ rel: 'src/a.ts', line: 3, rootKey: 'main' },
	{ rel: 'src/b.ts', line: 8, rootKey: 'ref' },
];

/** 保证弹窗挂载容器存在 */
function ensureRoot(): void {
	if (!document.getElementById('root')) {
		const root = document.createElement('div');
		root.id = 'root';
		document.body.appendChild(root);
	}
}

/** 渲染弹窗 */
function renderModal(props?: { onPick?: (item: DefinitionChoice) => void; onCancel?: () => void }) {
	const onPick = props?.onPick ?? jest.fn();
	const onCancel = props?.onCancel ?? jest.fn();
	render(
		<I18nProvider>
			<DefinitionPickerModal open items={ITEMS} onPick={onPick} onCancel={onCancel} />
		</I18nProvider>
	);
	return { onPick, onCancel };
}

describe('DefinitionPickerModal', () => {
	beforeEach(() => {
		ensureRoot();
	});

	it('列出全部定义候选（含文件名与行号）', () => {
		renderModal();
		expect(screen.getByText('a.ts')).toBeInTheDocument();
		expect(screen.getByText('b.ts')).toBeInTheDocument();
		expect(screen.getByText('src/a.ts')).toBeInTheDocument();
		expect(screen.getByText('src/b.ts')).toBeInTheDocument();
	});

	it('点击候选回调对应位置', () => {
		const { onPick } = renderModal();
		fireEvent.click(screen.getByText('b.ts'));
		expect(onPick).toHaveBeenCalledWith(ITEMS[1]);
	});

	it('取消只关闭弹窗，不触发跳转', () => {
		const { onPick, onCancel } = renderModal();
		const closeButton = document.querySelector('.ant-modal-close');
		expect(closeButton).not.toBeNull();
		fireEvent.click(closeButton!);
		expect(onCancel).toHaveBeenCalled();
		expect(onPick).not.toHaveBeenCalled();
	});
});
