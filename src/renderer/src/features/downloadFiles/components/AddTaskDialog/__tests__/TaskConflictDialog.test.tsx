import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { t } from '../../../i18n';
import { TaskConflictDialog } from '../TaskConflictDialog';
import type { DuplicateConflict } from '../duplicates';

/** 构造冲突 */
const createConflict = (
  overrides: Partial<DuplicateConflict> = {},
): DuplicateConflict => ({
  source: 'torrent',
  reason: 'active-info-hash',
  name: 'demo.torrent',
  existingTaskId: 'gid-1',
  existingTaskName: 'demo.torrent',
  existingTaskStatus: 'active',
  canViewExisting: true,
  canCreateCopy: true,
  canUseExisting: true,
  ...overrides,
});

describe('TaskConflictDialog', () => {
  it('提供查看已有任务、创建副本与使用已有文件', () => {
    const onViewExisting = jest.fn();
    const onCreateCopy = jest.fn();
    const onUseExisting = jest.fn();

    render(
      <TaskConflictDialog
        conflict={createConflict()}
        position={{ index: 1, total: 2 }}
        busy={false}
        onViewExisting={onViewExisting}
        onCreateCopy={onCreateCopy}
        onUseExisting={onUseExisting}
        onDismiss={jest.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: t('Show existing task') }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: t('Create copy') }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: t('Use existing files') }),
    );

    expect(onViewExisting).toHaveBeenCalledTimes(1);
    expect(onCreateCopy).toHaveBeenCalledTimes(1);
    expect(onUseExisting).toHaveBeenCalledTimes(1);
  });

  it('链接冲突不提供使用已有文件', () => {
    render(
      <TaskConflictDialog
        conflict={createConflict({
          source: 'links',
          reason: 'duplicate-uri',
          canUseExisting: false,
        })}
        position={{ index: 1, total: 1 }}
        busy={false}
        onViewExisting={jest.fn()}
        onCreateCopy={jest.fn()}
        onUseExisting={jest.fn()}
        onDismiss={jest.fn()}
      />,
    );

    expect(
      screen.queryByRole('button', { name: t('Use existing files') }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: t('Create copy') }),
    ).toBeInTheDocument();
  });

  it('处理中禁用所有操作', () => {
    render(
      <TaskConflictDialog
        conflict={createConflict()}
        position={{ index: 1, total: 1 }}
        busy
        onViewExisting={jest.fn()}
        onCreateCopy={jest.fn()}
        onUseExisting={jest.fn()}
        onDismiss={jest.fn()}
      />,
    );

    expect(
      screen.getByRole('button', { name: t('Show existing task') }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: t('Create copy') }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: t('Use existing files') }),
    ).toBeDisabled();
  });
});
