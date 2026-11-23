import { t } from '../../i18n';
import React from 'react';
import { Form, Input } from 'antd';
import { FileDown, Trash2 } from 'lucide-react';
import { DirectoryInput } from './DirectoryInput';
import { TorrentFilePanel } from './TorrentFilePanel';
import {
  Field,
  FieldLabel,
  FilePicker,
  HiddenInput,
  RemoveTorrentButton,
  TorrentEntryCard,
  TorrentEntryHead,
  TorrentEntryName,
  TorrentList,
} from './styles';
import type { TorrentEntry } from './types';

/** 种子标签页属性 */
export interface TorrentTabProps {
  /** 种子条目 */
  entries: TorrentEntry[];
  /** 历史目录 */
  history: string[];
  /** 收藏目录 */
  favorites?: string[];
  /** 切换收藏 */
  onToggleFavorite?: (directory: string) => void;
  /** 收藏操作是否进行中 */
  toggleFavoriteBusy?: boolean;
  /** 文件选择 */
  onFileChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  /** 移除条目 */
  onRemove: (key: string) => void;
  /** 更新选中文件 */
  onSelectionChange: (key: string, selected: number[]) => void;
}

/**
 * 种子标签页
 * @param props 标签页属性
 * @returns 种子标签页元素
 */
export const TorrentTab: React.FC<TorrentTabProps> = ({
  entries,
  history,
  favorites = [],
  onToggleFavorite,
  toggleFavoriteBusy = false,
  onFileChange,
  onRemove,
  onSelectionChange,
}: TorrentTabProps) => {
  return (
    <>
      <Field>
        <FieldLabel>{t("Torrent file")}</FieldLabel>
        <FilePicker>
          <FileDown />
          {entries.length > 0
            ? t("Add more torrent files ({0} selected)", { "0": entries.length })
            : t("Click to select .torrent files; multiple selection is supported")}
          <HiddenInput
            type="file"
            accept=".torrent"
            multiple
            onChange={onFileChange}
          />
        </FilePicker>
      </Field>
      {entries.length > 0 ? (
        <TorrentList>
          {entries.map((entry) => (
            <TorrentEntryCard key={entry.key}>
              <TorrentEntryHead>
                <TorrentEntryName title={entry.name}>
                  {entry.name}
                </TorrentEntryName>
                <RemoveTorrentButton
                  type="button"
                  aria-label={t("Remove {0}", { "0": entry.name })}
                  onClick={() => onRemove(entry.key)}
                >
                  <Trash2 />
                </RemoveTorrentButton>
              </TorrentEntryHead>
              {entry.metadata ? (
                <TorrentFilePanel
                  metadata={entry.metadata}
                  selected={entry.selected}
                  showName={false}
                  onChange={(selected) =>
                    onSelectionChange(entry.key, selected)
                  }
                />
              ) : null}
            </TorrentEntryCard>
          ))}
        </TorrentList>
      ) : null}
      <Form.Item name="magnet" label={t("Magnet link")}>
        <Input placeholder={t("magnet:?xt=urn:btih:…")} />
      </Form.Item>
      <Form.Item name="dir" label={t("Save to")}>
        <DirectoryInput
          placeholder={t("Select folder...")}
          history={history}
          favorites={favorites}
          onToggleFavorite={onToggleFavorite}
          toggleFavoriteBusy={toggleFavoriteBusy}
        />
      </Form.Item>
    </>
  );
};
