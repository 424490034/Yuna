/** 关闭确认弹窗：skip 勾选写入持久标记；未勾选时仅确认不写标记 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { SideConversationCloseConfirm } from '../SideConversationCloseConfirm';
import * as storage from '../../../../../../../agent-chat/src/utils/sideConversationStorage';

/** 写 skip 标记 spy */
const setSkipDeleteConfirmSpy = jest.spyOn(storage, 'setSkipDeleteConfirm');

/** 挂载确认弹窗（title 传真实 Tab 标题） */
function mountConfirm(open: boolean) {
	return render(
		<I18nProvider>
			<SideConversationCloseConfirm
				open={open}
				title="支线一"
				onConfirm={onConfirmMock}
				onCancel={onCancelMock}
			/>
		</I18nProvider>,
	);
}

const onConfirmMock = jest.fn();
const onCancelMock = jest.fn();

beforeEach(() => {
	// info Modal 挂载到窗口根容器 #root，测试环境先补桩
	document.body.innerHTML = '<div id="root"></div>';
	jest.resetAllMocks();
});

afterEach(() => {
	cleanup();
	document.body.innerHTML = '';
});

it('打开时渲染标题正文与操作按钮', () => {
	mountConfirm(true);
	expect(screen.getByText('关闭并删除侧边对话？')).toBeInTheDocument();
	expect(screen.getByText('「支线一」的对话记录将被删除，无法恢复。')).toBeInTheDocument();
	expect(screen.getByRole('button', { name: '关闭并删除' })).toBeInTheDocument();
	// info antd 两字中文按钮自动插空格（取 消），用正则匹配
	expect(screen.getByRole('button', { name: /取\s*消/ })).toBeInTheDocument();
});

it('取消时不写 skip 标记', () => {
	mountConfirm(true);
	fireEvent.click(screen.getByRole('button', { name: /取\s*消/ }));
	expect(onCancelMock).toHaveBeenCalledTimes(1);
	expect(setSkipDeleteConfirmSpy).not.toHaveBeenCalled();
});

it('确认且未勾选 skip：只确认不写标记', () => {
	mountConfirm(true);
	fireEvent.click(screen.getByRole('button', { name: '关闭并删除' }));
	expect(onConfirmMock).toHaveBeenCalledTimes(1);
	expect(setSkipDeleteConfirmSpy).not.toHaveBeenCalled();
});

it('勾选不再提示后确认：写入 skip 标记', () => {
	mountConfirm(true);
	fireEvent.click(screen.getByRole('checkbox'));
	fireEvent.click(screen.getByRole('button', { name: '关闭并删除' }));
	expect(onConfirmMock).toHaveBeenCalledTimes(1);
	expect(setSkipDeleteConfirmSpy).toHaveBeenCalledWith(true);
});
