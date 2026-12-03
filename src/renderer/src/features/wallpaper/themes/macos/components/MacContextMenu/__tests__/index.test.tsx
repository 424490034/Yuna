import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import { MacContextMenu } from '../index';
import { useContextMenu } from '../../../providers';
import type { MacMenuItem } from '../../../providers';

jest.mock('../../../providers', () => ({
  useContextMenu: jest.fn(),
}));

jest.mock('../../../hooks/useMacContextAction', () => ({
  useMacContextAction: () => ({ handleAction: jest.fn() }),
}));

jest.mock('../ComponentPanel', () => ({
  ComponentPanel: () => null,
}));

// info 构造右键菜单上下文
function makeContext(
  items: MacMenuItem[],
  setItems: jest.Mock,
): ReturnType<typeof useContextMenu> {
  return {
    visible: true,
    lastClick: { x: 100, y: 100, button: 'right' },
    items,
    config: { width: 312, secwid: 200 },
    animKey: 1,
    hide: jest.fn(),
    setItems,
    actionHandler: undefined,
  } as unknown as ReturnType<typeof useContextMenu>;
}

// info 构造编码 CLI 顶级菜单项
function makeCodeCliItem(children: MacMenuItem[]): MacMenuItem {
  return { key: 'code-cli', label: '编码 CLI', children };
}

// info 构造菜单项并绑定 mock 上下文
function setup(items: MacMenuItem[], setItems: jest.Mock) {
  const mockedUseContextMenu = useContextMenu as jest.MockedFunction<
    typeof useContextMenu
  >;
  mockedUseContextMenu.mockReturnValue(makeContext(items, setItems));
  return render(<MacContextMenu />);
}

describe('MacContextMenu 编码 CLI 异步刷新', () => {
  it('先展示加载占位，数据到达后更新已打开的二级菜单', async () => {
    const setItems = jest.fn();
    const loadingItem: MacMenuItem = {
      key: 'code-cli-loading',
      label: '加载中…',
      disabled: true,
    };
    const { rerender } = setup([makeCodeCliItem([loadingItem])], setItems);

    fireEvent.mouseOver(screen.getByText('编码 CLI').closest('button')!);
    expect(await screen.findByText('加载中…')).toBeInTheDocument();

    const nextItems = [
      makeCodeCliItem([
        {
          key: 'code-cli-tool-claude-code',
          label: 'Claude Code',
          children: [],
        },
      ]),
    ];
    const mockedUseContextMenu = useContextMenu as jest.MockedFunction<
      typeof useContextMenu
    >;
    mockedUseContextMenu.mockReturnValue(makeContext(nextItems, setItems));
    rerender(<MacContextMenu />);

    expect(await screen.findByText('Claude Code')).toBeInTheDocument();
    expect(screen.queryByText('加载中…')).not.toBeInTheDocument();
  });
});
