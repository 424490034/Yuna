/**
 * GeneralPetSoundFields.test — 桌宠语音播报开关契约测试
 * 覆盖：本地模型未就绪仍允许开启 / 子开关持久化
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../i18n';
import {
  GeneralPetSoundFields,
  type GeneralPetSoundFieldsProps,
} from '../GeneralPetSoundFields';

/** 设置快照工厂 */
const makeSettings = (
  overrides: Partial<GeneralPetSoundFieldsProps['settings']> = {},
): GeneralPetSoundFieldsProps['settings'] => ({
  skin: 'whale',
  enabled: true,
  soundEnabled: true,
  soundVolume: 60,
  soundDataUrl: '',
  voiceAnnounceEnabled: false,
  voiceAnnounceVolume: 60,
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
  peakMode: 'off',
  peakMultiplier: 1,
  peakHours: [],
  holidays: [],
  workdays: [],
  ...overrides,
});

/** 渲染字段组 */
function renderFields(settings: GeneralPetSoundFieldsProps['settings'], persistField = jest.fn()) {
  render(
    <I18nProvider>
      <GeneralPetSoundFields
        settings={settings}
        saving={false}
        savingKey=""
        persistField={persistField}
        shell={{} as NonNullable<Window['yunaShell']>}
      />
    </I18nProvider>,
  );
  return persistField;
}

describe('GeneralPetSoundFields 语音播报开关', () => {
  it('本地模型未就绪时仍允许开启（播放时自动回退）', async () => {
    const persistField = renderFields(makeSettings());

    fireEvent.click(screen.getByRole('switch', { name: /语音播报|Voice announcements/ }));

    await waitFor(() =>
      expect(persistField).toHaveBeenCalledWith(
        { voiceAnnounceEnabled: true },
        'voiceAnnounceEnabled',
      ),
    );
  });

  it('开启后展示子开关并可单独关闭', async () => {
    const persistField = renderFields(makeSettings({ voiceAnnounceEnabled: true }));

    fireEvent.click(screen.getByRole('switch', { name: /任务开工|Task start/ }));

    expect(persistField).toHaveBeenCalledWith(
      { voiceAnnounceWorkStart: false },
      'voiceAnnounceWorkStart',
    );
  });
});
