/**
 * GitUnavailableState 测试：非仓库状态展示初始化仓库入口。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { createTranslate } from '../../../../../../../agent-chat/src/i18n';
import { GitUnavailableState } from '../../../../../../../agent-chat/src/components/common/gitBadge';

const t = createTranslate('zh-CN');

describe('GitUnavailableState 初始化仓库', () => {
	it('非仓库状态提供初始化按钮并触发回调', () => {
		const onInitializeRepository = jest.fn();
		render(<GitUnavailableState t={t} reason="not_repo" onInitializeRepository={onInitializeRepository} />);

		fireEvent.click(screen.getByRole('button', { name: '初始化存储库' }));

		expect(onInitializeRepository).toHaveBeenCalledTimes(1);
	});

	it('非仓库状态未提供回调时不展示初始化按钮', () => {
		render(<GitUnavailableState t={t} reason="not_repo" />);
		expect(screen.queryByRole('button', { name: '初始化存储库' })).toBeNull();
	});

	it('其他异常状态不展示初始化按钮', () => {
		const onInitializeRepository = jest.fn();
		render(<GitUnavailableState t={t} reason="missing" onInitializeRepository={onInitializeRepository} />);
		expect(screen.queryByRole('button', { name: '初始化存储库' })).toBeNull();
	});
});
