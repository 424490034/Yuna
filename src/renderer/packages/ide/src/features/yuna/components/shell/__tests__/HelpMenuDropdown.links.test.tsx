/**
 * 帮助菜单外链测试：文档、发布说明、反馈问题三项启用并打开对应仓库页面。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { defaultT } from '../../../../../../../agent-chat/src/i18n';
import { HelpMenuDropdown } from '../AppShellMenubar';

/** 帮助菜单标签与目标页面 */
const HELP_LINKS = [
	['文档', 'https://github.com/424490034/Yuna'],
	['发布说明', 'https://github.com/424490034/Yuna/releases'],
	['反馈问题', 'https://github.com/424490034/Yuna/issues'],
] as const;

describe('HelpMenuDropdown', () => {
	it.each(HELP_LINKS)('点击「%s」通过系统浏览器打开 %s 并关闭菜单', (label, url) => {
		const invoke = jest.fn().mockResolvedValue({ ok: true });
		const onClose = jest.fn();
		const shell = { invoke } as unknown as NonNullable<Window['yunaShell']>;
		render(
			<HelpMenuDropdown
				t={defaultT}
				shell={shell}
				onClose={onClose}
				onOpenAutoUpdate={jest.fn()}
				onOpenAbout={jest.fn()}
				onToggleDevTools={jest.fn()}
			/>,
		);
		const item = screen.getByRole('menuitem', { name: label });
		expect(item.hasAttribute('disabled')).toBe(false);
		expect(item.getAttribute('title')).toBeNull();
		fireEvent.click(item);
		expect(invoke).toHaveBeenCalledTimes(1);
		expect(invoke).toHaveBeenCalledWith('shell:openExternalUrl', url);
		expect(onClose).toHaveBeenCalledTimes(1);
	});
});
