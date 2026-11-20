import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { DirectoryInput } from '../DirectoryInput';

jest.mock('../../../../../components/Form/FolderSelectInput', () => ({
  FolderSelectInput: ({
    value,
    placeholder,
  }: {
    value?: string;
    placeholder?: string;
  }) => <input readOnly value={value ?? ''} placeholder={placeholder} />,
}));

describe('DirectoryInput', () => {
  it('展示收藏目录与最近目录选项并支持选择', () => {
    const onChange = jest.fn();
    render(
      <DirectoryInput
        value="D:/current"
        onChange={onChange}
        favorites={['D:/favorite']}
        history={['D:/recent']}
      />,
    );

    fireEvent.change(
      screen.getByLabelText(/选择收藏目录|Select favorite directory/),
      { target: { value: 'D:/favorite' } },
    );
    expect(onChange).toHaveBeenCalledWith('D:/favorite');

    fireEvent.change(
      screen.getByLabelText(/选择最近目录|Select recent directory/),
      { target: { value: 'D:/recent' } },
    );
    expect(onChange).toHaveBeenCalledWith('D:/recent');
  });

  it('切换当前目录收藏状态', () => {
    const onToggleFavorite = jest.fn();
    render(
      <DirectoryInput
        value="D:/current"
        favorites={['D:/current']}
        onToggleFavorite={onToggleFavorite}
      />,
    );

    const favoriteButton = screen.getByRole('button', {
      name: /取消收藏|Remove from favorites/,
    });
    expect(favoriteButton).toHaveStyle({ width: '32px', height: '32px' });
    fireEvent.click(favoriteButton);
    expect(onToggleFavorite).toHaveBeenCalledWith('D:/current');
  });

  it('空目录禁用收藏按钮', () => {
    render(<DirectoryInput value="" onToggleFavorite={jest.fn()} />);
    expect(
      screen.getByRole('button', {
        name: /添加到收藏|Add to favorites/,
      }),
    ).toBeDisabled();
  });
});
