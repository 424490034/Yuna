import { t } from '../../../i18n';
import React from 'react';
import { Trash2 } from 'lucide-react';
import { FolderSelectInput } from '../../../../../components/Form/FolderSelectInput';
import { DownloaderButton } from '../../../components/ui/Button';
import { containsDirectory } from '../../../utils/directoryKey';
import { PanelSection, PanelTitle, RowHint } from './PanelStyles';
import {
  AddPicker,
  AddRow,
  EmptyText,
  List,
  ListItem,
  PathText,
  RowAction,
  favoriteActionKey,
} from './DirectorySectionStyles';

/** 收藏目录分区属性 */
export interface FavoriteDirectoriesSectionProps {
  /** 收藏目录 */
  favorites: string[];
  /** 已选目录 */
  selectedDirectory: string;
  /** 是否正在保存 */
  saving: boolean;
  /** 挂起操作标识 */
  pending: string | null;
  /** 选择目录 */
  onSelectDirectory: (next?: string) => void;
  /** 添加收藏 */
  onAddFavorite: () => void;
  /** 移除收藏 */
  onRemoveFavorite: (directory: string) => void;
}

/**
 * 收藏目录分区
 * @param props 分区属性
 * @returns 收藏目录分区
 */
export const FavoriteDirectoriesSection: React.FC<
  FavoriteDirectoriesSectionProps
> = ({
  favorites,
  selectedDirectory,
  saving,
  pending,
  onSelectDirectory,
  onAddFavorite,
  onRemoveFavorite,
}: FavoriteDirectoriesSectionProps) => {
  return (
    <PanelSection>
      <PanelTitle>{t('Favorite directories')}</PanelTitle>
      <RowHint>
        {t(
          'Directory preferences are stored locally and stay available when the download engine is offline',
        )}
      </RowHint>
      {favorites.length === 0 ? (
        <EmptyText>{t('No favorite directories')}</EmptyText>
      ) : (
        <List>
          {favorites.map((directory, index) => {
            const isPending = pending === favoriteActionKey(directory);
            return (
              <ListItem key={`favorite-${index}-${directory}`}>
                <PathText title={directory}>{directory}</PathText>
                <RowAction
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('Remove from favorites')}
                  disabled={saving}
                  loading={isPending}
                  onClick={() => onRemoveFavorite(directory)}
                >
                  {isPending ? null : <Trash2 aria-hidden="true" />}
                </RowAction>
              </ListItem>
            );
          })}
        </List>
      )}
      <AddRow>
        <AddPicker>
          <FolderSelectInput
            value={selectedDirectory}
            placeholder={t('Select a directory to add')}
            disabled={saving}
            onChange={onSelectDirectory}
          />
        </AddPicker>
        <DownloaderButton
          variant="primary"
          size="sm"
          loading={pending === favoriteActionKey(selectedDirectory)}
          disabled={
            !selectedDirectory.trim() ||
            saving ||
            containsDirectory(favorites, selectedDirectory)
          }
          onClick={onAddFavorite}
        >
          {t('Add favorite')}
        </DownloaderButton>
      </AddRow>
    </PanelSection>
  );
};
