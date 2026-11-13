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
  onFileChange,
  onRemove,
  onSelectionChange,
}: TorrentTabProps) => {
  return (
    <>
      <Field>
        <FieldLabel>种子文件</FieldLabel>
        <FilePicker>
          <FileDown />
          {entries.length > 0
            ? `继续添加种子文件（已选 ${entries.length} 个）`
            : '点击选择 .torrent 文件，可多选'}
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
                  aria-label={`移除 ${entry.name}`}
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
      <Form.Item name="magnet" label="磁力链接">
        <Input placeholder="magnet:?xt=urn:btih:…" />
      </Form.Item>
      <Form.Item name="dir" label="保存到">
        <DirectoryInput placeholder="选择文件夹…" history={history} />
      </Form.Item>
    </>
  );
};
