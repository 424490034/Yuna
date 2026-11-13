export type {
  LegacyDetectResult,
  LegacyImportItem,
  LegacyImportPreview,
  LegacyImportReport,
  LegacyImportReportItem,
  LegacyImportSource,
  LegacyItemType,
  LegacyReason,
  LegacyRunStage,
} from '../../../../../../main/utils/aria2/legacyImport/types';

/** 迁移流程忙碌状态 */
export type LegacyImportBusy =
  | 'detect'
  | 'add'
  | 'scan'
  | 'commit'
  | 'cancel'
  | 'activate'
  | null;
