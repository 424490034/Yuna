/**
 * GeneralPetSoundFields.test — 桌宠语音播报开关契约测试
 * 覆盖：本地模型未就绪仍允许开启 / 子开关持久化
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { makeTestPetSettings } from '../../../../../../../../agent-chat/src/vendor/main/utils/petDesktop/petSettings';
import {
  GeneralPetSoundFields,
  type GeneralPetSoundFieldsProps,
} from '../../../../../../../../agent-chat/src/components/settings/general/GeneralPetSoundFields';

/** 设置快照工厂（保留原 mock 差异字段：播报关/音源 cue/峰谷关/无高峰时段） */
const makeSettings = (
  overrides: Partial<GeneralPetSoundFieldsProps['settings']> = {},
): GeneralPetSoundFieldsProps['settings'] =>
  makeTestPetSettings({
    voiceAnnounceEnabled: false,
    voiceAnnounceSourcePriority: 'cue',
    peakMode: 'off',
    peakMultiplier: 1,
    peakHours: [],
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

  it('默认选中预录短句优先，点击 TTS 后持久化', () => {
    const persistField = renderFields(makeSettings({ voiceAnnounceEnabled: true }));

    const cue = screen.getByRole('button', {
      name: /预录短句优先|Pre-recorded cues first/,
    });
    const tts = screen.getByRole('button', {
      name: /TTS 音色优先|TTS voice first/,
    });
    expect(cue).toHaveAttribute('aria-pressed', 'true');
    expect(tts).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(tts);
    expect(persistField).toHaveBeenCalledWith(
      { voiceAnnounceSourcePriority: 'tts' },
      'voiceAnnounceSourcePriority',
    );
  });
});
