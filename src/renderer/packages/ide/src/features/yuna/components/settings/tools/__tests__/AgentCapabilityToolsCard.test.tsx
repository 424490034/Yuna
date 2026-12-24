import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { AgentCapabilityToolsCard } from '../../../../../../../../agent-chat/src/components/settings/tools/AgentCapabilityToolsCard';

describe('AgentCapabilityToolsCard', () => {
  it('读取默认关闭并写回开启值', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'settings:get') {
        return { tools: { agentCapabilityToolsEnabled: false } };
      }
      return undefined;
    });
    const shell = { invoke } as unknown as NonNullable<Window['yunaShell']>;
    render(
      <I18nProvider>
        <AgentCapabilityToolsCard shell={shell} />
      </I18nProvider>,
    );

    const toggle = await screen.findByRole('switch');
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('settings:set', {
        tools: { agentCapabilityToolsEnabled: true },
      });
    });
  });
});
