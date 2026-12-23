// info 网关来源切换卡片渲染与交互单测

import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { GatewaySourceSwitch } from '../../../../../../../../agent-chat/src/components/settings/codeCli/GatewaySourceSwitch';

describe('GatewaySourceSwitch', () => {
  it('marks the active source and emits the next source on click', () => {
    const onChange = jest.fn();
    render(
      <I18nProvider>
        <GatewaySourceSwitch source="builtin" onChange={onChange} />
      </I18nProvider>,
    );
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    expect(radios[1]).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(radios[1]);
    expect(onChange).toHaveBeenCalledWith('configured');
  });
});
