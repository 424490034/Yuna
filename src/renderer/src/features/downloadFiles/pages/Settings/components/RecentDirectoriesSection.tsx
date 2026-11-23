import { t } from '../../../i18n';
import React from 'react';
import { Star, Trash2 } from 'lucide-react';
import { DownloaderButton } from '../../../components/ui/Button';
import { containsDirectory } from '../../../utils/directoryKey';
import { Actions, PanelSection, PanelTitle } from './PanelStyles';
import {
  EmptyText,
  List,
  ListItem,
  PathText,
  RowAction,
  favoriteActionKey,
  historyActionKey,
} from './DirectorySectionStyles';

/** 最近目录分区属性 */
export interface RecentDirectoriesSectionProps {
  /** 历史目录 */
  history: string[];
  /** 收藏目录 */
  favorites: string[];
  /** 是否正在读取 */
  loading: boolean;
  /** 是否正在保存 */
  saving: boolean;
  /** 挂起操作标识 */
  pending: string | null;
  /** 刷新 */
  onRefresh: () => void;
  /** 添加收藏 */
  onStar: (directory: string) => void;
  /** 移除单个目录 */
  onRemove: (directory: string) => void;
  /** 清空目录 */
  onClear: () => void;
}

/**
 * 最近目录分区
 * @param props 分区属性
 * @returns 最近目录分区
 */
export const RecentDirectoriesSection: React.FC<
  RecentDirectoriesSectionProps
> = ({
  history,
  favorites,
  loading,
  saving,
  pending,
  onRefresh,
  onStar,
  onRemove,
  onClear,
}: RecentDirectoriesSectionProps) => {
  return (
    <PanelSection>
      <PanelTitle>{t('Recent directories')}</PanelTitle>
      {history.length === 0 ? (
        <EmptyText>{t('No recent directories')}</EmptyText>
      ) : (
        <List>
          {history.map((directory, index) => {
            const isFavorite = containsDirectory(favorites, directory);
            const favoritePending = pending === favoriteActionKey(directory);
            const historyPending = pending === historyActionKey(directory);
            return (
              <ListItem key={`history-${index}-${directory}`}>
                <PathText title={directory}>{directory}</PathText>
                <RowAction
                  size="icon-sm"
                  variant="ghost"
                  aria-label={
                    isFavorite
                      ? t('Remove from favorites')
                      : t('Add to favorites')
                  }
                  aria-pressed={isFavorite}
                  disabled={saving || isFavorite}
                  loading={favoritePending}
                  onClick={() => onStar(directory)}
                >
                  {favoritePending ? null : (
                    <Star
                      aria-hidden="true"
                      fill={isFavorite ? 'currentColor' : 'none'}
                    />
                  )}
                </RowAction>
                <RowAction
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('Remove')}
                  disabled={saving}
                  loading={historyPending}
                  onClick={() => onRemove(directory)}
                >
                  {historyPending ? null : <Trash2 aria-hidden="true" />}
                </RowAction>
              </ListItem>
            );
          })}
        </List>
      )}
      <Actions>
        <DownloaderButton
          variant="outline"
          size="sm"
          loading={loading}
          onClick={onRefresh}
        >
          {t('Refresh')}
        </DownloaderButton>
        <DownloaderButton
          variant="outline"
          size="sm"
          loading={pending === 'history:clear'}
          disabled={saving || history.length === 0}
          onClick={onClear}
        >
          {t('Clear recent directories')}
        </DownloaderButton>
      </Actions>
    </PanelSection>
  );
};
