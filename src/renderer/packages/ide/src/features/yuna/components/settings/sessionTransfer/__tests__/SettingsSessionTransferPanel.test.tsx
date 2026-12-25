/** 会话传输面板：导出/导入调用 RPC、外部会话列表与导入、错误提示 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { SettingsSessionTransferPanel } from '../../../../../../../../agent-chat/src/components/settings/sessionTransfer/SettingsSessionTransferPanel';

/** RPC 请求替身 */
const request = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/apis/sessionPack', () => ({
  useSessionPackRpc: () => [{}, request],
}));

/** 渲染面板 */
function renderPanel() {
  return render(
    <I18nProvider>
      <SettingsSessionTransferPanel
        threadId="thread-a"
        threadTitle="会话标题"
        workspaceRoot={'D:\\ws'}
      />
    </I18nProvider>,
  );
}

describe('SettingsSessionTransferPanel', () => {
  beforeEach(() => {
    request.mockReset();
  });

  it('渲染三张设置卡且标题不重复', () => {
    const { container } = renderPanel();
    const titles = [...container.querySelectorAll('.ref-settings-agent-card-title')].map(
      (node) => node.textContent,
    );
    expect(titles).toEqual(['会话包导出', '导入会话包', '外部会话', '从磁盘恢复会话']);
    expect(container.querySelectorAll('.ref-settings-agent-card')).toHaveLength(4);
    expect(container.querySelector('.ref-settings-panel--session-transfer')).not.toBeNull();
  });

  it('默认带出当前会话身份并调用导出 RPC', async () => {
    request.mockResolvedValue({ data: { ok: true, path: 'D:\\packs\\thread-a.tar' } });
    renderPanel();
    expect(screen.getByLabelText('会话线程 id')).toHaveValue('thread-a');
    expect(screen.getByLabelText('工作区键')).toHaveValue('D:\\ws');
    expect(screen.getByLabelText('会话标题')).toHaveValue('会话标题');

    fireEvent.click(screen.getByRole('button', { name: '导出会话包' }));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    expect(request).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'export',
        threadId: 'thread-a',
        workspaceKey: 'D:\\ws',
        title: '会话标题',
        format: 'tar',
      }),
    });
  });

  it('导出失败时展示可读错误', async () => {
    request.mockResolvedValue({ data: { ok: false, error: '包已损坏' } });
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: '导出会话包' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('包已损坏');
  });

  it('刷新外部会话并导入单条记录', async () => {
    request
      .mockResolvedValueOnce({
        data: {
          ok: true,
          sessions: [
            { source: 'claude', id: 'ext-1', path: 'C:\\claude\\ext-1.jsonl', cwd: 'D:\\ws', title: '外部标题', createdAt: 1, modifiedAt: 2 },
          ],
        },
      })
      .mockResolvedValueOnce({ data: { ok: true, threadId: 'local-1', title: '外部标题' } });
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: '刷新列表' }));
    expect(await screen.findByText('外部标题')).toBeInTheDocument();
    expect(screen.getByText('C:\\claude\\ext-1.jsonl')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '导入' }));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(request).toHaveBeenLastCalledWith({
      data: {
        action: 'foreign-import',
        source: 'claude',
        sourcePath: 'C:\\claude\\ext-1.jsonl',
        workspaceKey: 'D:\\ws',
        title: '外部标题',
      },
    });
  });

  it('导入会话包缺少文件名时提示且不发请求', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: '导入会话包' }));
    expect(request).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('请输入包文件名');
  });

  it('导入携带工作区键并展示还原后的本地会话', async () => {
    request.mockResolvedValue({
      data: {
        ok: true,
        restored: true,
        threadId: 'restored-1',
        payloadBytes: 128,
        warnings: [],
      },
    });
    renderPanel();
    fireEvent.change(screen.getByLabelText('包文件名'), { target: { value: 'session.ypack' } });
    fireEvent.click(screen.getByRole('button', { name: '导入会话包' }));

    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    expect(request).toHaveBeenCalledWith({
      data: { action: 'import', fileName: 'session.ypack', workspaceKey: 'D:\\ws' },
    });
    expect(await screen.findByText(/已还原本地会话 restored-1/)).toBeInTheDocument();
  });

  it('导入缺少工作区键时提示且不发请求', () => {
    render(
      <I18nProvider>
        <SettingsSessionTransferPanel threadId="thread-a" threadTitle="会话标题" />
      </I18nProvider>,
    );
    fireEvent.change(screen.getByLabelText('包文件名'), { target: { value: 'session.tar' } });
    fireEvent.click(screen.getByRole('button', { name: '导入会话包' }));
    expect(request).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('请先填写工作区键');
  });

  it('恢复按钮调用 threads:recoverFromDisk 并展示恢复数量', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true, recoveredCount: 3 });
    render(
      <I18nProvider>
        <SettingsSessionTransferPanel
          threadId="thread-a"
          threadTitle="会话标题"
          workspaceRoot={'D:\\ws'}
          shell={{ invoke }}
        />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '扫描并恢复会话' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledWith('threads:recoverFromDisk');
    expect(await screen.findByText('已恢复 3 个历史会话')).toBeInTheDocument();
  });

  it('恢复失败时展示可读错误', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: false, error: 'session-root-unavailable' });
    render(
      <I18nProvider>
        <SettingsSessionTransferPanel threadId="thread-a" threadTitle="会话标题" shell={{ invoke }} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '扫描并恢复会话' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('session-root-unavailable');
  });
});
