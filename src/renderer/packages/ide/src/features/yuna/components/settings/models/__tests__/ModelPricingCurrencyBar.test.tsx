// info 全局币种/汇率设置栏单测：默认值保存与双向汇率联动
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { ModelPricingCurrencyBar } from '../../../../../../../../agent-chat/src/components/settings/models/ModelPricingCurrencyBar';

/** 渲染设置栏 */
function renderBar(onSave = jest.fn()) {
	render(
		<I18nProvider>
			<ModelPricingCurrencyBar currency="USD" usdToCny={6.6693} saving={false} onSave={onSave} />
		</I18nProvider>
	);
	return onSave;
}

describe('ModelPricingCurrencyBar', () => {
	it('默认展示美元与双向汇率，保存原值', () => {
		const onSave = renderBar();
		expect(screen.getByText('全局统计币种')).toBeInTheDocument();
		fireEvent.click(screen.getByText('保存汇率'));
		expect(onSave).toHaveBeenCalledWith({ pricingCurrency: 'USD', usdToCny: 6.6693 });
	});

	it('修改美元兑人民币时反向汇率联动', () => {
		const onSave = renderBar();
		const [usdInput, cnyInput] = screen.getAllByRole('spinbutton') as HTMLInputElement[];
		fireEvent.change(usdInput!, { target: { value: '7' } });
		expect(Number(cnyInput!.value)).toBeCloseTo(0.1429, 4);
		fireEvent.click(screen.getByText('保存汇率'));
		expect(onSave).toHaveBeenCalledWith({ pricingCurrency: 'USD', usdToCny: 7 });
	});
});
