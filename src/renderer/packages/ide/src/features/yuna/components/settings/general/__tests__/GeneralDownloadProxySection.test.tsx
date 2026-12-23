/**
 * 本地下载代理区块可见行为测试：开关、地址/绕过字段与错误提示、全局模型代理改名。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { GeneralDownloadProxySection } from '../../../../../../../../agent-chat/src/components/settings/general/GeneralDownloadProxySection';
import { GeneralProxySection } from '../../../../../../../../agent-chat/src/components/settings/general/GeneralProxySection';

/** 渲染被测区块（包 I18nProvider 提供可见文案） */
function renderSection(value: { enabled: boolean; url: string; noProxy: string }): jest.Mock {
	const onChange = jest.fn();
	render(
		<I18nProvider>
			<GeneralDownloadProxySection value={value} onChange={onChange} />
		</I18nProvider>,
	);
	return onChange;
}

describe('GeneralDownloadProxySection', () => {
	it('关闭时不展示地址与绕过列表字段', () => {
		renderSection({ enabled: false, url: '', noProxy: '' });
		expect(screen.getAllByText('IDE 内部下载与更新代理').length).toBeGreaterThan(0);
		expect(screen.getByText('启用 IDE 内部下载代理')).toBeInTheDocument();
		expect(screen.queryByLabelText('代理地址')).not.toBeInTheDocument();
	});

	it('说明文案明确不作用于下载中心任务', () => {
		renderSection({ enabled: false, url: '', noProxy: '' });
		expect(screen.getByText(/不作用于下载中心任务/)).toBeInTheDocument();
	});

	it('开启时展示地址与绕过列表，并支持切换开关', () => {
		const onChange = renderSection({ enabled: true, url: 'http://127.0.0.1:7890', noProxy: '' });
		expect(screen.getByLabelText('代理地址')).toHaveValue('http://127.0.0.1:7890');
		expect(screen.getByLabelText('绕过列表')).toBeInTheDocument();
		fireEvent.click(screen.getByRole('switch'));
		expect(onChange).toHaveBeenCalledWith({
			enabled: false,
			url: 'http://127.0.0.1:7890',
			noProxy: '',
		});
	});

	it('非法代理地址展示格式错误提示', () => {
		renderSection({ enabled: true, url: 'ftp://127.0.0.1:21', noProxy: '' });
		expect(screen.getByText('代理地址格式无效')).toBeInTheDocument();
	});
});

describe('GeneralProxySection', () => {
	it('模型代理开关文案为「启用全局模型代理」', () => {
		render(
			<I18nProvider>
				<GeneralProxySection
					value={{ enabled: false, url: '', noProxy: '' }}
					onChange={jest.fn()}
				/>
			</I18nProvider>,
		);
		expect(screen.getByText('启用全局模型代理')).toBeInTheDocument();
	});
});
