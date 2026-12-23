import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { PetSettings } from '../../../../../../../../agent-chat/src/vendor/main/utils/petDesktop/petSettings';
import { makeTestPetSettings } from '../../../../../../../../agent-chat/src/vendor/main/utils/petDesktop/petSettings';
import {
  GeneralPetBehaviorFields,
  type GeneralPetBehaviorFieldsProps,
} from '../../../../../../../../agent-chat/src/components/settings/general/GeneralPetBehaviorFields';

/** 设置快照（保留原 mock 差异字段：播报关/音源 cue/峰谷关/无高峰时段） */
const makeSettings = (): PetSettings =>
  makeTestPetSettings({
    voiceAnnounceEnabled: false,
    voiceAnnounceSourcePriority: 'cue',
    peakMode: 'off',
    peakMultiplier: 1,
    peakHours: [],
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
