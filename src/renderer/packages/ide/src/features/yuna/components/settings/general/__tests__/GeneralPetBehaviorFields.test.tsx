import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../i18n';
import type { PetSettings } from '../../../../../../../../../../main/utils/petDesktop/petSettings';
import {
  GeneralPetBehaviorFields,
  type GeneralPetBehaviorFieldsProps,
} from '../GeneralPetBehaviorFields';

/** 设置快照 */
const makeSettings = (): PetSettings => ({
  skin: 'whale',
  enabled: true,
  soundEnabled: true,
  soundVolume: 60,
  soundDataUrl: '',
  voiceAnnounceEnabled: false,
  voiceAnnounceVolume: 60,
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
  pricing: [],
  pricingCurrency: 'USD',
  usdToCny: 6.6693,
  peakMode: 'off',
  peakMultiplier: 1,
  peakHours: [],
  holidays: [],
  workdays: [],
});

/** 渲染行为字段组 */
function renderFields(
  settings: PetSettings,
  persistField: GeneralPetBehaviorFieldsProps['persistField'],
) {
  const makeToggleHandler = (key: keyof PetSettings) => () => {
    persistField({ [key]: !settings[key] } as Partial<PetSettings>, key);
  };
  render(
    <I18nProvider>
      <GeneralPetBehaviorFields
        settings={settings}
        saving={false}
        makeToggleHandler={makeToggleHandler}
        persistField={persistField}
      />
    </I18nProvider>,
  );
}

describe('GeneralPetBehaviorFields 下载通知', () => {
  it('展示下载通知开关并提交开启', () => {
    const persistField = jest.fn();
    renderFields(makeSettings(), persistField);

    const toggle = screen.getByRole('switch', {
      name: /下载通知|Download notifications/,
    });
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(toggle);
    expect(persistField).toHaveBeenCalledWith(
      { downloadNotice: true },
      'downloadNotice',
    );
  });
});
