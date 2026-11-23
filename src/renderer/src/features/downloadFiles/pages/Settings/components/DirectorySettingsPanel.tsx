import { t } from '../../../i18n';
import React, { useCallback, useState } from 'react';
import { useDirectoryPreferences } from '../../../hooks/useDirectoryPreferences';
import { useMessage } from '../../../../../hooks/useMessage';
import { Spinner } from '../../../components/ui/Feedback';
import {
  Divider,
  PanelBody,
  StatusLine,
} from './PanelStyles';
import { FavoriteDirectoriesSection } from './FavoriteDirectoriesSection';
import { RecentDirectoriesSection } from './RecentDirectoriesSection';

/**
 * 下载目录设置面板
 * 管理收藏目录与最近目录，读写本地偏好，不依赖下载引擎
 * @returns 目录设置面板
 */
export const DirectorySettingsPanel: React.FC = () => {
  const message = useMessage();
  const {
    favorites,
    history,
    loading,
    saving,
    pending,
    toggleFavorite,
    addFavorite,
    removeHistory,
    clearHistory,
    refresh,
  } = useDirectoryPreferences();
  const [selectedDirectory, setSelectedDirectory] = useState('');

  // 选择目录变更
  const handleSelectDirectory = useCallback((next?: string) => {
    setSelectedDirectory(next ?? '');
  }, []);

  // 刷新目录偏好
  const handleRefresh = useCallback(() => {
    void refresh();
  }, [refresh]);

  // 添加收藏目录
  const handleAddFavorite = useCallback(async () => {
    const value = selectedDirectory.trim();
    if (!value) {
      return;
    }
    const ok = await addFavorite(value);
    if (!ok) {
      message.error(t('Failed to update directory preferences'));
      return;
    }
    setSelectedDirectory('');
    message.success(t('Favorite added'));
  }, [addFavorite, message, selectedDirectory]);

  // 移除收藏目录
  const handleRemoveFavorite = useCallback(
    async (directory: string) => {
      const ok = await toggleFavorite(directory);
      if (!ok) {
        message.error(t('Failed to update directory preferences'));
        return;
      }
      message.success(t('Favorite removed'));
    },
    [message, toggleFavorite],
  );

  // 从最近目录添加收藏
  const handleStarRecent = useCallback(
    async (directory: string) => {
      const ok = await toggleFavorite(directory);
      if (!ok) {
        message.error(t('Failed to update directory preferences'));
        return;
      }
      message.success(t('Favorite added'));
    },
    [message, toggleFavorite],
  );

  // 移除单个最近目录
  const handleRemoveRecent = useCallback(
    async (directory: string) => {
      const ok = await removeHistory(directory);
      if (!ok) {
        message.error(t('Failed to update directory preferences'));
        return;
      }
      message.success(t('Removed from recent directories'));
    },
    [message, removeHistory],
  );

  // 清空最近目录
  const handleClearRecent = useCallback(async () => {
    const ok = await clearHistory();
    if (!ok) {
      message.error(t('Failed to update directory preferences'));
      return;
    }
    message.success(t('Recent directories cleared'));
  }, [clearHistory, message]);

  return (
    <PanelBody>
      {loading && favorites.length === 0 && history.length === 0 ? (
        <StatusLine>
          <span>
            <Spinner $size={14} /> {t('Loading directories...')}
          </span>
        </StatusLine>
      ) : null}
      <FavoriteDirectoriesSection
        favorites={favorites}
        selectedDirectory={selectedDirectory}
        saving={saving}
        pending={pending}
        onSelectDirectory={handleSelectDirectory}
        onAddFavorite={() => {
          void handleAddFavorite();
        }}
        onRemoveFavorite={(directory) => {
          void handleRemoveFavorite(directory);
        }}
      />
      <Divider />
      <RecentDirectoriesSection
        history={history}
        favorites={favorites}
        loading={loading}
        saving={saving}
        pending={pending}
        onRefresh={handleRefresh}
        onStar={(directory) => {
          void handleStarRecent(directory);
        }}
        onRemove={(directory) => {
          void handleRemoveRecent(directory);
        }}
        onClear={() => {
          void handleClearRecent();
        }}
      />
    </PanelBody>
  );
};
