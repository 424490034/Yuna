/** Git 变更文件菜单的 Forge 插件出口回归。 */
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { ScmChangeRow, type ScmRowActions } from '../ScmChangeRow';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { publishDshWorkspaceNavigationSnapshot } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceNavigationBridge';

const actions: ScmRowActions = {
  stage: () => undefined,
  unstage: () => undefined,
  discard: () => undefined,
  openFile: () => undefined,
  openChange: () => undefined,
  copyPath: () => undefined,
  reveal: () => undefined,
};

afterEach(() => {
  pluginSlotRegistry.dispose('test:forge-file-menu');
  publishDshWorkspaceNavigationSnapshot({});
});

describe('ScmChangeRow forge.changes.file.menu', () => {
  it('向插件传递当前会话 target 与变更文件事实', () => {
    publishDshWorkspaceNavigationSnapshot({ sessionId: 'thread-forge' });
    pluginSlotRegistry.register({
      slotId: 'forge.changes.file.menu',
      pluginId: 'test:forge-file-menu',
      renderer: (ctx) => {
        const owner = ctx as unknown as {
          target?: { sessionId?: string };
          file?: { path?: string; status?: string };
        };
        return (
          <div data-testid="forge-file-action">
            {owner.target?.sessionId}:{owner.file?.path}:{owner.file?.status}
          </div>
        );
      },
    });
    const { container } = render(
      <I18nProvider>
        <ScmChangeRow rel="src/a.ts" xy=" M" section="unstaged" actions={actions} />
      </I18nProvider>,
    );
    fireEvent.contextMenu(container.querySelector('.ref-scm-row') as Element);
    expect(screen.getByTestId('forge-file-action')).toHaveTextContent('thread-forge:src/a.ts:modified');
  });
});