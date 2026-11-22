import { t } from '../../../i18n';
import React from 'react';
import {
  DownloaderInput,
  DownloaderSelect,
  DownloaderSwitch,
  DownloaderTextarea,
} from '../../../components/ui/Form';
import { PIECE_LENGTH_OPTIONS } from '../utils';
import {
  Field,
  FieldHint,
  FieldLabel,
  Row,
  Section,
  SectionTitle,
  SwitchRow,
  SwitchText,
} from '../styles';

/** 元数据表单值 */
export interface TorrentMetadataValues {
  /** Tracker 文本 */
  trackers: string;
  /** WebSeed 文本 */
  webSeeds: string;
  /** 备注 */
  comment: string;
  /** 来源标记 */
  sourceTag: string;
  /** 是否私有 */
  isPrivate: boolean;
  /** 分片大小选项 */
  pieceLength: string;
}

/** 元数据表单属性 */
export interface MetadataFormProps {
  /** 当前值 */
  values: TorrentMetadataValues;
  /** 是否禁用 */
  disabled: boolean;
  /** 值变更 */
  onChange: (patch: Partial<TorrentMetadataValues>) => void;
}

/**
 * 种子元数据表单
 * @param props 表单属性
 * @returns 元数据表单元素
 */
export const MetadataForm: React.FC<MetadataFormProps> = ({
  values,
  disabled,
  onChange,
}: MetadataFormProps) => {
  return (
    <Section aria-labelledby="create-torrent-meta-title">
      <SectionTitle id="create-torrent-meta-title">{t("Metadata")}</SectionTitle>
      <Field>
        <FieldLabel htmlFor="create-torrent-trackers">
          {t("Trackers (one per line)")}
        </FieldLabel>
        <DownloaderTextarea
          id="create-torrent-trackers"
          spellCheck={false}
          disabled={disabled}
          value={values.trackers}
          placeholder="https://tracker.example.com/announce"
          onChange={(event) => onChange({ trackers: event.target.value })}
        />
        <FieldHint>{t("Supports HTTP / HTTPS / UDP, up to 64 entries")}</FieldHint>
      </Field>
      <Field>
        <FieldLabel htmlFor="create-torrent-web-seeds">
          {t("WebSeeds (one per line)")}
        </FieldLabel>
        <DownloaderTextarea
          id="create-torrent-web-seeds"
          spellCheck={false}
          disabled={disabled}
          value={values.webSeeds}
          placeholder="https://mirror.example.com/files/"
          onChange={(event) => onChange({ webSeeds: event.target.value })}
        />
      </Field>
      <Row>
        <Field>
          <FieldLabel htmlFor="create-torrent-comment">{t("Comment")}</FieldLabel>
          <DownloaderInput
            id="create-torrent-comment"
            disabled={disabled}
            maxLength={2048}
            value={values.comment}
            onChange={(event) => onChange({ comment: event.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="create-torrent-source">{t("Source")}</FieldLabel>
          <DownloaderInput
            id="create-torrent-source"
            disabled={disabled}
            maxLength={256}
            value={values.sourceTag}
            onChange={(event) => onChange({ sourceTag: event.target.value })}
          />
        </Field>
      </Row>
      <Row>
        <Field>
          <FieldLabel htmlFor="create-torrent-piece">{t("Piece size")}</FieldLabel>
          <DownloaderSelect
            id="create-torrent-piece"
            options={[...PIECE_LENGTH_OPTIONS]}
            disabled={disabled}
            value={values.pieceLength}
            onChange={(event) => onChange({ pieceLength: event.target.value })}
          />
        </Field>
        <SwitchRow>
          <SwitchText>
            <FieldLabel>{t("Private")}</FieldLabel>
            <FieldHint>{t("A private torrent needs at least one tracker")}</FieldHint>
          </SwitchText>
          <DownloaderSwitch
            checked={values.isPrivate}
            disabled={disabled}
            ariaLabel={t("Private torrent")}
            onChange={(checked) => onChange({ isPrivate: checked })}
          />
        </SwitchRow>
      </Row>
    </Section>
  );
};
