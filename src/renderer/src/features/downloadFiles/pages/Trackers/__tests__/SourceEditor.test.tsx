import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { t } from '../../../i18n';
import type { TrackerSource } from '../../../../../../../main/utils/aria2/tracker/types';
import { TrackerSourceEditor } from '../components/SourceEditor';

/** 构造来源 */
const buildSource = (overrides: Partial<TrackerSource>): TrackerSource => ({
  id: 'source-a',
  label: 'Source A',
  url: 'https://a.example/list.txt',
  builtin: false,
  enabled: true,
  cdn: false,
  ...overrides,
});

/** 读取确认框底部按钮 */
const findFooterButtons = async (): Promise<HTMLButtonElement[]> => {
  const dialog = await screen.findByRole('dialog');
  return Array.from(
    dialog.querySelectorAll<HTMLButtonElement>('.ant-modal-footer button'),
  );
};

describe('TrackerSourceEditor 自定义来源删除', () => {
  it('内置来源不显示删除入口，自定义来源显示删除入口', () => {
    const { rerender } = render(
      <TrackerSourceEditor
        sources={[buildSource({ builtin: true })]}
        catalog={[]}
        onChange={jest.fn()}
      />,
    );
    expect(
      screen.queryByLabelText(t('Remove custom source')),
    ).not.toBeInTheDocument();

    rerender(
      <TrackerSourceEditor
        sources={[buildSource({})]}
        catalog={[]}
        onChange={jest.fn()}
      />,
    );
    expect(
      screen.getByLabelText(t('Remove custom source')),
    ).toBeInTheDocument();
  });

  it('删除前需要确认，取消不保存', async () => {
    const onChange = jest.fn();
    render(
      <TrackerSourceEditor
        sources={[buildSource({})]}
        catalog={[]}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByLabelText(t('Remove custom source')));
    expect(
      await screen.findByText(
        t('Remove {0} from custom sources?', { '0': 'Source A' }),
      ),
    ).toBeInTheDocument();
    const buttons = await findFooterButtons();
    fireEvent.click(buttons[0]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('确认后保存删除后的来源列表', async () => {
    const onChange = jest.fn().mockResolvedValue(undefined);
    render(
      <TrackerSourceEditor
        sources={[buildSource({})]}
        catalog={[]}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByLabelText(t('Remove custom source')));
    const buttons = await findFooterButtons();
    fireEvent.click(buttons[buttons.length - 1]);

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith([]);
    });
  });

  it('保存失败时保留原来源列表', async () => {
    const onChange = jest.fn().mockRejectedValue(new Error('save failed'));
    render(
      <TrackerSourceEditor
        sources={[buildSource({})]}
        catalog={[]}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByLabelText(t('Remove custom source')));
    const buttons = await findFooterButtons();
    fireEvent.click(buttons[buttons.length - 1]);

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith([]);
    });
    expect(screen.getByText('Source A')).toBeInTheDocument();
  });
});
