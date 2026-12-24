/** 历史会话备份检索弹窗：加载、空态、错误、命中片段与跳转 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import { I18nProvider, useI18n } from '../../../../../../../agent-chat/src/i18n';
import { ArchiveSearchModal } from '../ArchiveSearchModal';

/** 检索请求替身 */
const mockRun = jest.fn();

jest.mock('../../../apis/archiveSearch', () => ({
  useArchiveSearch: () => ({ run: mockRun }),
}));

/** 渲染弹窗 */
function renderModal(props?: {
  onClose?: () => void;
  onSelectThread?: (threadId: string, workspaceKey: string) => void;
}) {
  const onClose = props?.onClose ?? jest.fn();
  const onSelectThread = props?.onSelectThread ?? jest.fn();
  render(
    <I18nProvider>
      <ArchiveSearchModal open onClose={onClose} onSelectThread={onSelectThread} />
    </I18nProvider>,
  );
  return { onClose, onSelectThread };
}

/** 切换英文语言 */
function SwitchToEnglish() {
  const { setLocale } = useI18n();
  React.useEffect(() => {
    setLocale('en');
  }, [setLocale]);
  return null;
}

/** 打开前提供弹层挂载根 */
function ensureRoot(): void {
  if (!document.getElementById('root')) {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
  }
}

describe('ArchiveSearchModal', () => {
  beforeEach(() => {
    mockRun.mockReset();
    ensureRoot();
  });

  it('初始展示引导文案且搜索按钮在空词时禁用', () => {
    renderModal();
    expect(screen.getByText('输入关键词后按回车或点击搜索，检索历史会话备份。')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '搜索' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('输入关键词后按回车或点击搜索');
  });

  it('打开时聚焦搜索框，Esc 可关闭弹窗', async () => {
    const onClose = jest.fn();
    renderModal({ onClose });
    const input = screen.getByLabelText('输入标题或消息关键词');
    await waitFor(() => expect(input).toHaveFocus());

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('输入框回车可触发检索', async () => {
    mockRun.mockResolvedValue({ records: [], text: '', caughtUp: true });
    renderModal();
    const input = screen.getByLabelText('输入标题或消息关键词');
    fireEvent.change(input, { target: { value: 'enter' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(mockRun).toHaveBeenCalledWith({ query: 'enter' }));
  });

  it('检索结果列表具备可访问名称，长片段带完整 title', async () => {
    const longSnippet = '长片段'.repeat(60);
    mockRun.mockResolvedValue({
      records: [
        {
          threadId: 't1',
          file: 'f',
          workspaceKey: 'ws-a',
          title: 'T',
          createdAt: 1,
          updatedAt: 2,
          messages: 1,
          matches: [{ source: 'user', text: longSnippet, at: 1 }],
        },
      ],
      text: '',
      caughtUp: true,
    });
    renderModal();
    fireEvent.change(screen.getByLabelText('输入标题或消息关键词'), {
      target: { value: 'long' },
    });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));

    expect(await screen.findByRole('list', { name: '历史会话备份检索结果' })).toBeInTheDocument();
    expect(screen.getByText(longSnippet)).toHaveAttribute('title', longSnippet);
  });

  it('英文语言下渲染英文文案', async () => {
    render(
      <I18nProvider>
        <SwitchToEnglish />
        <ArchiveSearchModal open onClose={jest.fn()} onSelectThread={jest.fn()} />
      </I18nProvider>,
    );

    expect(await screen.findByText('Search Session Backups')).toBeInTheDocument();
    expect(screen.getByLabelText('Enter a title or message keyword')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
  });

  it('检索命中展示标题与片段并可跳转会话', async () => {
    mockRun.mockResolvedValue({
      records: [
        {
          threadId: 't1',
          file: 'D:\\sessions\\ws-a\\t1.jsonl',
          workspaceKey: 'ws-a',
          title: '发布记录',
          createdAt: 1,
          updatedAt: 2,
          messages: 3,
          matches: [
            { source: 'title', text: '发布记录', at: null },
            { source: 'user', text: '请检查 release checklist', at: 10 },
          ],
        },
      ],
      text: '',
      caughtUp: true,
    });
    const { onSelectThread, onClose } = renderModal();

    fireEvent.change(screen.getByLabelText('输入标题或消息关键词'), {
      target: { value: 'release' },
    });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));

    expect(await screen.findByText('发布记录')).toBeInTheDocument();
    expect(screen.getByText('请检查 release checklist')).toBeInTheDocument();
    await waitFor(() =>
      expect(mockRun).toHaveBeenCalledWith({ query: 'release' }),
    );

    fireEvent.click(screen.getByRole('button', { name: /发布记录/ }));
    expect(onSelectThread).toHaveBeenCalledWith('t1', 'ws-a');
    expect(onClose).toHaveBeenCalled();
  });

  it('检索进行中展示加载态', async () => {
    let resolveRun: (value: unknown) => void = () => undefined;
    mockRun.mockReturnValue(
      new Promise((resolve) => {
        resolveRun = resolve;
      }),
    );
    renderModal();
    fireEvent.change(screen.getByLabelText('输入标题或消息关键词'), {
      target: { value: 'pending' },
    });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    expect(await screen.findByText('正在检索历史会话备份…')).toBeInTheDocument();
    /* 检索进行中禁用输入，避免并发请求 */
    expect(screen.getByLabelText('输入标题或消息关键词')).toBeDisabled();
    resolveRun({ records: [], text: '', caughtUp: true });
    await waitFor(() =>
      expect(screen.queryByText('正在检索历史会话备份…')).not.toBeInTheDocument(),
    );
  });

  it('无命中展示空态', async () => {
    mockRun.mockResolvedValue({ records: [], text: '', caughtUp: true });
    renderModal();
    fireEvent.change(screen.getByLabelText('输入标题或消息关键词'), {
      target: { value: 'missing' },
    });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    expect(await screen.findByText('没有匹配的历史会话备份。')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('没有匹配的历史会话备份。');
  });

  it('检索失败展示错误', async () => {
    mockRun.mockRejectedValue(new Error('索引不可用'));
    renderModal();
    fireEvent.change(screen.getByLabelText('输入标题或消息关键词'), {
      target: { value: 'boom' },
    });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('索引不可用');
  });

  it('索引未追平时展示提示', async () => {
    mockRun.mockResolvedValue({
      records: [
        {
          threadId: 't1',
          file: 'f',
          workspaceKey: 'ws-a',
          title: 'T',
          createdAt: 1,
          updatedAt: 2,
          messages: 1,
          matches: [],
        },
      ],
      text: '',
      caughtUp: false,
    });
    renderModal();
    fireEvent.change(screen.getByLabelText('输入标题或消息关键词'), {
      target: { value: 'term' },
    });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    expect(
      await screen.findByText('索引正在追赶：最近会话的消息可能尚未收录。'),
    ).toBeInTheDocument();
  });
});
