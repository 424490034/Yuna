/**
 * GeneralVoiceLocalModelFields：只展示当前本地模型并跳转管理页，不再重复模型选择器。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import { DEFAULT_VOICE_TTS_SETTINGS } from '../../../../../../../../agent-chat/src/vendor/shared/ide/voiceTtsSettings';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { GeneralVoiceLocalModelFields } from '../../../../../../../../agent-chat/src/components/settings/general/GeneralVoiceLocalModelFields';

describe('GeneralVoiceLocalModelFields', () => {
  it('展示当前本地模型与管理跳转，不渲染重复的模型选择器', () => {
    const onPatch = jest.fn();
    const dispatchSpy = jest.spyOn(window, 'dispatchEvent');
    render(
      <I18nProvider>
        <GeneralVoiceLocalModelFields
          settings={{ ...DEFAULT_VOICE_TTS_SETTINGS, localTtsModel: 'mms-en' }}
          onPatch={onPatch}
        />
      </I18nProvider>,
    );

    expect(screen.getByText('当前本地模型：MMS English')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '管理本地模型' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '本地合成模型' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '管理本地模型' }));
    const event = dispatchSpy.mock.calls.at(-1)?.[0] as CustomEvent<{ nav: string }>;
    expect(event.type).toBe('yuna-shell:openSettings');
    expect(event.detail).toEqual({ nav: 'localModels' });
    dispatchSpy.mockRestore();
  });
});
