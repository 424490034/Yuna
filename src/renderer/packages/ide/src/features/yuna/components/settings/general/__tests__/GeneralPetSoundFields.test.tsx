/**
 * GeneralPetSoundFields.test — 桌宠语音播报开关契约测试
 * 覆盖：本地引擎未就绪阻止开启并提示 / 系统引擎正常开启
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { message } from 'antd';
import { I18nProvider } from '../../../../i18n';
import {
  GeneralPetSoundFields,
  type GeneralPetSoundFieldsProps,
} from '../GeneralPetSoundFields';

/** 语音能力自检替身 */
const mockQueryVoiceStatus = jest.fn();

jest.mock('../../../../apis/petSettings', () => ({
  usePetVoiceStatus: () => [{}, mockQueryVoiceStatus],
}));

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
  pricingCurrency: 'USD',
  usdToCny: 6.6693,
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
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(message, 'warning').mockImplementation(() => ({} as never));
  });

  it('本地引擎未就绪时阻止开启并提示', async () => {
    mockQueryVoiceStatus.mockResolvedValue({
      data: { tts: { engine: 'local', ok: false, modelReady: false } },
    });
    const persistField = renderFields(makeSettings());

    fireEvent.click(screen.getByRole('switch', { name: /语音播报|Voice announcements/ }));

    await waitFor(() => expect(message.warning).toHaveBeenCalled());
    expect(persistField).not.toHaveBeenCalled();
  });

  it('系统引擎可用时正常开启', async () => {
    mockQueryVoiceStatus.mockResolvedValue({
      data: { tts: { engine: 'system', ok: true, modelReady: true } },
    });
    const persistField = renderFields(makeSettings());

    fireEvent.click(screen.getByRole('switch', { name: /语音播报|Voice announcements/ }));

    await waitFor(() =>
      expect(persistField).toHaveBeenCalledWith(
        { voiceAnnounceEnabled: true },
        'voiceAnnounceEnabled',
      ),
    );
  });
});
