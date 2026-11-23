import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DirectorySettingsPanel } from '../components/DirectorySettingsPanel';

/** 切换收藏 mock */
const mockToggleFavorite = jest.fn().mockResolvedValue(true);
/** 添加收藏 mock */
const mockAddFavorite = jest.fn().mockResolvedValue(true);
/** 移除历史 mock */
const mockRemoveHistory = jest.fn().mockResolvedValue(true);
/** 清空历史 mock */
const mockClearHistory = jest.fn().mockResolvedValue(true);
/** 刷新 mock */
const mockRefresh = jest.fn().mockResolvedValue(undefined);

/** 目录偏好 hook mock */
const mockPreferenceState = {
  favorites: ['D:/favorite'],
  history: ['D:/recent', 'D:/old'],
  loading: false,
  saving: false,
  pending: null as string | null,
  toggleFavorite: mockToggleFavorite,
  addFavorite: mockAddFavorite,
  removeHistory: mockRemoveHistory,
  clearHistory: mockClearHistory,
  refresh: mockRefresh,
};

jest.mock('../../../hooks/useDirectoryPreferences', () => ({
  useDirectoryPreferences: () => mockPreferenceState,
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  }),
}));

jest.mock('../../../../../components/Form/FolderSelectInput', () => ({
  FolderSelectInput: ({ value }: { value?: string }) => (
    <input readOnly value={value ?? ''} />
  ),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockPreferenceState.favorites = ['D:/favorite'];
  mockPreferenceState.history = ['D:/recent', 'D:/old'];
});

describe('DirectorySettingsPanel', () => {
  it('展示收藏与最近目录', () => {
    render(<DirectorySettingsPanel />);
    expect(screen.getByText('D:/favorite')).toBeInTheDocument();
    expect(screen.getByText('D:/recent')).toBeInTheDocument();
    expect(screen.getByText('D:/old')).toBeInTheDocument();
  });

  it('移除收藏目录', async () => {
    render(<DirectorySettingsPanel />);
    fireEvent.click(
      screen.getAllByRole('button', {
        name: /取消收藏|Remove from favorites/,
      })[0],
    );
    await waitFor(() => {
      expect(mockToggleFavorite).toHaveBeenCalledWith('D:/favorite');
    });
  });

  it('从最近目录添加收藏', async () => {
    render(<DirectorySettingsPanel />);
    fireEvent.click(
      screen.getAllByRole('button', {
        name: /添加到收藏|Add to favorites/,
      })[0],
    );
    await waitFor(() => {
      expect(mockToggleFavorite).toHaveBeenCalledWith('D:/recent');
    });
  });

  it('移除最近目录并清空列表', async () => {
    render(<DirectorySettingsPanel />);
    fireEvent.click(
      screen.getAllByRole('button', { name: /^移除$|^Remove$/ })[0],
    );
    await waitFor(() => {
      expect(mockRemoveHistory).toHaveBeenCalledWith('D:/recent');
    });

    fireEvent.click(
      screen.getByRole('button', {
        name: /清空最近目录|Clear recent directories/,
      }),
    );
    await waitFor(() => {
      expect(mockClearHistory).toHaveBeenCalledTimes(1);
    });
  });
});
