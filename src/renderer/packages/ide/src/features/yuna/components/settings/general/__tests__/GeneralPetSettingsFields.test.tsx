/**
 * GeneralPetSettingsFields — 桌宠设置新增字段组渲染与落盘协作。
 *
 * 覆盖：AI 双模型下拉值构建/还原、记忆轮数与配图上限夹取、
 * 物理参数夹取、碎碎念与梦话分钟↔秒换算、通知开关切换。
 */
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { makeTestPetSettings } from '../../../../../../../../agent-chat/src/vendor/main/utils/petDesktop/petSettings';
import { GeneralPetPhysicsFields } from '../../../../../../../../agent-chat/src/components/settings/general/GeneralPetPhysicsFields';
import { GeneralPetAiFields, buildModelOptions, toModelValue } from '../../../../../../../../agent-chat/src/components/settings/general/GeneralPetAiFields';
import { GeneralPetRhythmFields } from '../../../../../../../../agent-chat/src/components/settings/general/GeneralPetRhythmFields';
import { GeneralPetInstancesFields } from '../../../../../../../../agent-chat/src/components/settings/general/GeneralPetInstancesFields';

/** 渲染包装（提供 i18n 上下文） */
const renderWithI18n = (node: React.ReactElement) => render(<I18nProvider>{node}</I18nProvider>);

describe('buildModelOptions 与 toModelValue', () => {
	it('按条目构建 provider::model 值并带提供商显示名', () => {
		const options = buildModelOptions(
			[{ id: 'prov-a', displayName: 'Acme', paradigm: 'openai-compatible' }],
			[{ id: 'e1', providerId: 'prov-a', displayName: 'GPT-X', requestName: 'gpt-x' }],
		);
		expect(options).toEqual([{ value: 'prov-a::gpt-x', label: 'Acme / GPT-X' }]);
	});

	it('未配置模型时还原为空串', () => {
		expect(toModelValue({ provider: '', model: '' })).toBe('');
		expect(toModelValue({ provider: 'p', model: 'm' })).toBe('p::m');
	});
});

describe('GeneralPetAiFields', () => {
	it('切换闲聊模型时写入 ai.chatModel 两字段', () => {
		const settings = makeTestPetSettings({});
		const persistField = jest.fn();
		renderWithI18n(
			<GeneralPetAiFields
				settings={settings}
				saving={false}
				persistField={persistField}
				modelProviders={[{ id: 'prov-a', displayName: 'Acme', paradigm: 'openai-compatible' }]}
				modelEntries={[{ id: 'e1', providerId: 'prov-a', displayName: 'GPT-X', requestName: 'gpt-x' }]}
			/>,
		);
		/** 闲聊模型下拉（两个下拉中第二个） */
		const selects = screen.getAllByRole('combobox');
		fireEvent.change(selects[1], { target: { value: 'prov-a::gpt-x' } });
		expect(persistField).toHaveBeenCalledWith(
			expect.objectContaining({ ai: expect.objectContaining({ chatModel: { provider: 'prov-a', model: 'gpt-x' } }) }),
			'ai.chatModel',
		);
	});

	it('记忆轮数超上限时夹取到 200', () => {
		const settings = makeTestPetSettings({});
		const persistField = jest.fn();
		renderWithI18n(
			<GeneralPetAiFields
				settings={settings}
				saving={false}
				persistField={persistField}
				modelProviders={[]}
				modelEntries={[]}
			/>,
		);
		/** 记忆轮数输入（无模型时唯一的 number 输入） */
		const input = screen.getAllByRole('spinbutton')[0];
		fireEvent.change(input, { target: { value: '999' } });
		expect(persistField).toHaveBeenCalledWith(
			expect.objectContaining({ ai: expect.objectContaining({ chatMemoryRounds: 200 }) }),
			'ai.chatMemoryRounds',
		);
	});
});

describe('GeneralPetPhysicsFields', () => {
	it('重力超上限时夹取到 5000', () => {
		const settings = makeTestPetSettings({});
		const persistField = jest.fn();
		renderWithI18n(<GeneralPetPhysicsFields settings={settings} saving={false} persistField={persistField} />);
		/** 首个数值输入为重力 */
		const gravityInput = screen.getAllByRole('spinbutton')[0];
		fireEvent.change(gravityInput, { target: { value: '99999' } });
		expect(persistField).toHaveBeenCalledWith(
			expect.objectContaining({ physics: expect.objectContaining({ gravity: 5000 }) }),
			'physics.gravity',
		);
	});

	it('切换触顶反弹写入布尔反向值', () => {
		const settings = makeTestPetSettings({});
		const persistField = jest.fn();
		renderWithI18n(<GeneralPetPhysicsFields settings={settings} saving={false} persistField={persistField} />);
		/** 三个物理开关中的第一个（触顶反弹） */
		const toggles = screen.getAllByRole('switch');
		fireEvent.click(toggles[0]);
		expect(persistField).toHaveBeenCalledWith(
			expect.objectContaining({ physics: expect.objectContaining({ ceilingBounce: false }) }),
			'physics.ceilingBounce',
		);
	});
});

describe('GeneralPetRhythmFields', () => {
	it('碎碎念分钟换算为秒落盘', () => {
		const settings = makeTestPetSettings({ eventsRefreshSec: { balance: 1800, whisper: 300, sleepTalk: 60 } });
		const persistField = jest.fn();
		renderWithI18n(
			<GeneralPetRhythmFields
				settings={settings}
				saving={false}
				makeToggleHandler={() => () => undefined}
				persistField={persistField}
			/>,
		);
		/** 首个输入为碎碎念分钟 */
		const whisperInput = screen.getAllByRole('spinbutton')[0];
		expect(whisperInput).toHaveValue(5);
		fireEvent.change(whisperInput, { target: { value: '30' } });
		expect(persistField).toHaveBeenCalledWith(
			expect.objectContaining({ eventsRefreshSec: expect.objectContaining({ whisper: 1800 }) }),
			'eventsRefreshSec.whisper',
		);
	});

	it('碎碎念低于下限时夹取到 5 分钟', () => {
		const settings = makeTestPetSettings({ eventsRefreshSec: { balance: 1800, whisper: 300, sleepTalk: 60 } });
		const persistField = jest.fn();
		renderWithI18n(
			<GeneralPetRhythmFields
				settings={settings}
				saving={false}
				makeToggleHandler={() => () => undefined}
				persistField={persistField}
			/>,
		);
		const whisperInput = screen.getAllByRole('spinbutton')[0];
		fireEvent.change(whisperInput, { target: { value: '1' } });
		expect(persistField).toHaveBeenCalledWith(
			expect.objectContaining({ eventsRefreshSec: expect.objectContaining({ whisper: 300 }) }),
			'eventsRefreshSec.whisper',
		);
	});

	it('通知开关调用切换处理器', () => {
		const settings = makeTestPetSettings({});
		const makeToggleHandler = jest.fn(() => jest.fn());
		renderWithI18n(
			<GeneralPetRhythmFields
				settings={settings}
				saving={false}
				makeToggleHandler={makeToggleHandler}
				persistField={jest.fn()}
			/>,
		);
		/** 两个通知开关 */
		const toggles = screen.getAllByRole('switch');
		fireEvent.click(toggles[0]);
		expect(makeToggleHandler).toHaveBeenCalledWith('notificationsEnabled');
	});
});

describe('GeneralPetInstancesFields', () => {
	it('新增宠物写入追加后的实例数组', () => {
		const settings = makeTestPetSettings({});
		const persistField = jest.fn();
		renderWithI18n(
			<GeneralPetInstancesFields
				settings={settings}
				saving={false}
				persistField={persistField}
				packRoots={['main', 'whale']}
			/>,
		);
		fireEvent.click(screen.getByText('新增宠物'));
		/** 追加后的实例数组（原 1 只 + 新增 1 只） */
		const patch = persistField.mock.calls[0][0];
		expect(patch.pets).toHaveLength(settings.pets.length + 1);
		expect(persistField.mock.calls[0][1]).toBe('pets.add');
	});

	it('仅有一只宠物时删除按钮禁用', () => {
		const settings = makeTestPetSettings({ pets: [makeTestPetSettings({}).pets[0]] });
		renderWithI18n(
			<GeneralPetInstancesFields
				settings={settings}
				saving={false}
				persistField={jest.fn()}
				packRoots={['main']}
			/>,
		);
		expect(screen.getByRole('button', { name: '删除' })).toBeDisabled();
	});

	it('尺寸超上限时夹取到 400', () => {
		const settings = makeTestPetSettings({});
		const persistField = jest.fn();
		renderWithI18n(
			<GeneralPetInstancesFields
				settings={settings}
				saving={false}
				persistField={persistField}
				packRoots={['main']}
			/>,
		);
		const sizeInput = screen.getAllByRole('spinbutton')[0];
		fireEvent.change(sizeInput, { target: { value: '9999' } });
		const patch = persistField.mock.calls[0][0];
		expect(patch.pets[0].size).toBe(400);
	});

	it('切换展示面写入对应值', () => {
		const settings = makeTestPetSettings({});
		const persistField = jest.fn();
		renderWithI18n(
			<GeneralPetInstancesFields
				settings={settings}
				saving={false}
				persistField={persistField}
				packRoots={['main']}
			/>,
		);
		/** 首个下拉为展示面 */
		const displaySelect = screen.getAllByRole('combobox')[0];
		fireEvent.change(displaySelect, { target: { value: 'desktop' } });
		const patch = persistField.mock.calls[0][0];
		expect(patch.pets[0].display).toBe('desktop');
	});
});
