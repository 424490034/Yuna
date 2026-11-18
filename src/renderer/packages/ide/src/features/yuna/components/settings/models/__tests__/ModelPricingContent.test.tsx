// info 模型计价页组装测试：全局币种栏、价目卡与消耗统计区块可见
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../i18n';
import type { PetSettings } from '../../../../../../../../../../main/utils/petDesktop/petSettings';
import { ModelPricingContent } from '../ModelPricingContent';

/** 设置快照 */
const mockSettings: PetSettings = {
	skin: 'whale',
	enabled: true,
	soundEnabled: true,
	soundVolume: 60,
	soundDataUrl: '',
	voiceAnnounceEnabled: false,
	voiceAnnounceSourcePriority: 'cue',
	voiceAnnounceApproval: true,
	voiceAnnounceWorkStart: true,
	voiceAnnounceWorkEnd: true,
	voiceAnnounceSubtask: true,
	voiceAnnounceLongWork: true,
	voiceAnnounceMilestone: true,
	voiceAnnounceInteraction: true,
	workOutputBubble: true,
	subagentBubble: true,
	bubbleNotice: true,
	downloadNotice: false,
	pomodoroEnabled: true,
	pomodoroMinutes: 25,
	nightCareEnabled: true,
	nightCareMinutes: 20,
	theaterEnabled: true,
	size: 260,
	posX: null,
	posY: null,
	clickToIde: true,
	launchWithIde: false,
	costEnabled: true,
	pricing: [
		{
			currency: 'USD',
			providerId: 'prov-a',
			modelId: 'gpt-x',
			modelLabel: 'GPT-X',
			crossProvider: true,
			markupMode: 'none',
			markupValue: 0,
			input: 1,
			output: 2,
			cacheRead: 0,
			cacheWrite: 0,
		},
	],
	pricingCurrency: 'USD',
	usdToCny: 6.6693,
	peakMode: 'multiplier',
	peakMultiplier: 2,
	peakHours: [],
	holidays: [],
	workdays: [],
};

const mockGetSettings = jest.fn();

jest.mock('../../../../apis/petSettings', () => ({
	useGetPetSettings: () => [
		{},
		() => Promise.resolve({ data: { ok: true, settings: { settings: mockSettings } } }),
	],
	useUpdatePetSettings: () => [{ loading: false }, jest.fn()],
}));

jest.mock('../../../../hooks/useCostDashboard', () => ({
	useCostDashboard: () => ({
		data: {
			ok: true,
			currency: 'USD',
			fromMs: new Date(2026, 0, 1).getTime(),
			toMs: new Date(2026, 0, 2).getTime(),
			totals: {
				currency: 'USD',
				input: 1,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				total: 1,
				tokens: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, total: 1_000_000 },
				turnCount: 1,
			},
			daily: [],
			byModel: [],
			byProvider: [],
			byPurpose: [],
			pricing: [],
			details: [],
		},
		loading: false,
		refresh: jest.fn(),
	}),
}));

describe('ModelPricingContent', () => {
	beforeEach(() => {
		mockGetSettings.mockClear();
	});

	it('渲染全局币种、价目卡与消耗统计', async () => {
		render(
			<I18nProvider>
				<ModelPricingContent
					modelProviders={[{ id: 'prov-a', displayName: 'Acme', paradigm: 'openai-compatible' }]}
					modelEntries={[{ id: 'entry-1', providerId: 'prov-a', displayName: 'GPT-X', requestName: 'gpt-x' }]}
				/>
			</I18nProvider>
		);
		expect(await screen.findByText('全局统计币种')).toBeInTheDocument();
		expect(screen.getByText('模型计价')).toBeInTheDocument();
		expect(screen.getByText('消耗统计')).toBeInTheDocument();
		expect(screen.getByText('GPT-X')).toBeInTheDocument();
	});
});
