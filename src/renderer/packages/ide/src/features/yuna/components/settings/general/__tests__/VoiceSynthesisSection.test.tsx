// info 「语音合成」区块：全局参数 + 三个入口覆盖卡片
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { VoiceSynthesisSection } from '../../../../../../../../agent-chat/src/components/settings/general/VoiceSynthesisSection';

// info 引擎字段组依赖本地模型下载接口，此处只验证区块结构
jest.mock('../../../../../../../../agent-chat/src/components/settings/general/GeneralVoiceTtsEngineFields', () => ({
  GeneralVoiceTtsEngineFields: () => <div data-testid="tts-engine-fields" />,
}));

describe('VoiceSynthesisSection', () => {
  it('渲染全局参数与三个入口覆盖卡片', () => {
    render(
      <I18nProvider>
        <VoiceSynthesisSection shell={null} />
      </I18nProvider>,
    );

    expect(screen.getByText('语音合成')).toBeInTheDocument();
    // info 「语音朗读」仅作为入口覆盖卡片标题出现
    expect(screen.getByText('语音朗读')).toBeInTheDocument();
    expect(screen.getByText('播放音量')).toBeInTheDocument();
    expect(screen.getByText('避让音量')).toBeInTheDocument();
    expect(screen.getByText('入口定制')).toBeInTheDocument();
    expect(screen.getByText('桌宠播报')).toBeInTheDocument();
    expect(screen.getByText('QQ 语音回复')).toBeInTheDocument();
    expect(screen.getAllByText('跟随全局').length).toBeGreaterThanOrEqual(3);
  });
});
