/** OneBot 进阶区块：风险未确认只给入口，确认后开放模式切换 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { OneBotConfigSection } from '../../../../../../../../agent-chat/src/components/settings/bots/OneBotConfigSection';
import type { BotIntegrationConfig } from '../../../../../../../../agent-chat/src/types/botSettingsTypes';

/** 构造 QQ 机器人草稿 */
function makeDraft(): BotIntegrationConfig {
	return {
		id: 'bot-qq',
		platform: 'qq',
		name: 'QQ 机器人',
		enabled: true,
		onebot: { enabled: false, allowUsers: [], allowGroups: [] },
	} as BotIntegrationConfig;
}

/** 渲染区块 */
function renderSection(riskAcknowledged: boolean, onRequestRiskAck = jest.fn()) {
	return render(
		<I18nProvider>
			<OneBotConfigSection
				t={((key: string) => key) as never}
				draft={makeDraft()}
				onChangeDraft={jest.fn()}
				riskAcknowledged={riskAcknowledged}
				onRequestRiskAck={onRequestRiskAck}
			/>
		</I18nProvider>,
	);
}

it('风险未确认时只展示进阶入口并触发确认', () => {
	const onRequestRiskAck = jest.fn();
	renderSection(false, onRequestRiskAck);
	expect(screen.queryByRole('button', { name: 'settings.bots.onebot.modeOfficial' })).toBeNull();
	fireEvent.click(screen.getByRole('button', { name: 'settings.bots.onebot.advancedEntry' }));
	expect(onRequestRiskAck).toHaveBeenCalledTimes(1);
});

it('风险确认后展示官方与桥接模式', () => {
	renderSection(true);
	expect(screen.getByRole('button', { name: 'settings.bots.onebot.modeOfficial' })).toBeInTheDocument();
	expect(screen.getByRole('button', { name: 'settings.bots.onebot.modeBridge' })).toBeInTheDocument();
});
