/**
 * vendors.test — 平台供应商预设响应补充默认地址与协议
 */
import vendorsHandler from '../vendors';

describe('openclaw providers vendors handler', () => {
	it('补齐共享注册表的默认 Base URL 与请求协议', async () => {
		const vendors = await vendorsHandler();
		const deepseek = vendors.find((vendor) => vendor.id === 'deepseek');
		expect(deepseek).toMatchObject({
			defaultBaseUrl: 'https://api.deepseek.com/v1',
			apiProtocol: 'openai-completions',
		});
		const anthropic = vendors.find((vendor) => vendor.id === 'anthropic');
		expect(anthropic?.apiProtocol).toBe('anthropic-messages');
		const google = vendors.find((vendor) => vendor.id === 'google');
		expect(google?.apiProtocol).toBe('google-gemini');
	});

	it('保留静态清单中已声明的默认地址', async () => {
		const vendors = await vendorsHandler();
		const zai = vendors.find((vendor) => vendor.id === 'zai');
		expect(zai?.defaultBaseUrl).toBe('https://open.bigmodel.cn/api/paas/v4');
	});
});
