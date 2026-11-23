import { t } from '../../i18n';
import React, { useMemo } from 'react';
import styled, { keyframes } from 'styled-components';
import { Loader2, Star } from 'lucide-react';
import { FolderSelectInput } from '../../../../components/Form/FolderSelectInput';
import { DownloaderSelect } from '../ui/Form';
import { containsDirectory } from '../../utils/directoryKey';

/** 根容器 */
const Root = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  min-width: 0;
`;

/** 目录输入容器 */
const InputWrap = styled.div`
  flex: 1 1 180px;
  min-width: 0;
`;

/** 目录选择容器 */
const SelectWrap = styled.div`
  width: 144px;
  flex-shrink: 0;

  & > select {
    width: 100%;
  }
`;

/** 旋转动画 */
const spin = keyframes`
  to {
    transform: rotate(360deg);
  }
`;

/** 加载图标 */
const SpinIcon = styled(Loader2)`
  animation: ${spin} 700ms linear infinite;
`;

/** 收藏按钮 */
const FavoriteButton = styled.button<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: ${(props) =>
    props.$active ? 'var(--dl-foreground)' : 'var(--dl-muted-foreground)'};
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--dl-accent);
    color: var(--dl-foreground);
  }

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  & > svg {
    width: 16px;
    height: 16px;
  }
`;

/** 目录输入属性 */
export interface DirectoryInputProps {
  /** 当前目录 */
  value?: string;
  /** 目录变更 */
  onChange?: (value?: string) => void;
  /** 历史目录 */
  history?: string[];
  /** 收藏目录 */
  favorites?: string[];
  /** 切换收藏 */
  onToggleFavorite?: (directory: string) => void;
  /** 移除历史目录 */
  onRemoveHistory?: (directory: string) => void;
  /** 收藏操作是否进行中 */
  toggleFavoriteBusy?: boolean;
  /** 占位文案 */
  placeholder?: string;
}

/**
 * 带历史与收藏目录选择的目录输入
 * @param props 输入属性
 * @returns 目录输入元素
 */
export const DirectoryInput: React.FC<DirectoryInputProps> = ({
  value,
  onChange,
  history = [],
  favorites = [],
  onToggleFavorite,
  toggleFavoriteBusy = false,
  placeholder,
}: DirectoryInputProps) => {
  // 当前目录是否已收藏
  const favoriteActive = useMemo(
    () => containsDirectory(favorites, value ?? ''),
    [favorites, value],
  );
  // 收藏目录选项
  const favoriteOptions = useMemo(
    () => [
      { label: t('Favorite directories'), value: '' },
      ...favorites.map((directory) => ({ label: directory, value: directory })),
    ],
    [favorites],
  );
  // 历史目录选项
  const recentOptions = useMemo(
    () => [
      { label: t('Recent directories'), value: '' },
      ...history.map((directory) => ({ label: directory, value: directory })),
    ],
    [history],
  );
  // 是否可切换收藏
  const canToggleFavorite = Boolean(value?.trim()) && Boolean(onToggleFavorite);

  return (
    <Root>
      <InputWrap>
        <FolderSelectInput
          value={value}
          placeholder={placeholder}
          onChange={onChange}
        />
      </InputWrap>
      {favorites.length > 0 ? (
        <SelectWrap>
          <DownloaderSelect
            options={favoriteOptions}
            value=""
            aria-label={t('Select favorite directory')}
            onChange={(event) => {
              if (event.target.value) {
                onChange?.(event.target.value);
              }
            }}
          />
        </SelectWrap>
      ) : null}
      {history.length > 0 ? (
        <SelectWrap>
          <DownloaderSelect
            options={recentOptions}
            value=""
            aria-label={t('Select recent directory')}
            onChange={(event) => {
              if (event.target.value) {
                onChange?.(event.target.value);
              }
            }}
          />
        </SelectWrap>
      ) : null}
      {onToggleFavorite ? (
        <FavoriteButton
          type="button"
          $active={favoriteActive}
          disabled={!canToggleFavorite || toggleFavoriteBusy}
          aria-label={
            favoriteActive
              ? t('Remove from favorites')
              : t('Add to favorites')
          }
          aria-pressed={favoriteActive}
          onClick={() => {
            if (value?.trim()) {
              onToggleFavorite(value);
            }
          }}
        >
          {toggleFavoriteBusy ? (
            <SpinIcon aria-hidden="true" />
          ) : (
            <Star
              aria-hidden="true"
              fill={favoriteActive ? 'currentColor' : 'none'}
            />
          )}
        </FavoriteButton>
      ) : null}
    </Root>
  );
};
