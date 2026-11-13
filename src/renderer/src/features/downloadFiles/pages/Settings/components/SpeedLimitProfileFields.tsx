import { t } from '../../../i18n';
import React from 'react';
import type {
  SpeedLimitSettings,
  TurtleState,
} from '../../../../../apis/aria2/speedLimit';
import {
  DownloaderInput,
  DownloaderSelect,
} from '../../../components/ui/Form';
import {
  ControlColumn,
  PanelTitle,
  Row,
  RowHint,
  RowLabel,
  RowText,
} from './PanelStyles';
import { TURTLE_OPTIONS, withProfile } from './speedLimitPanelUtils';

/** 档位字段属性 */
export interface SpeedLimitProfileFieldsProps {
  /** 当前设置 */
  draft: SpeedLimitSettings;
  /** 设置变更 */
  onChange: (next: SpeedLimitSettings) => void;
}

/**
 * 双档限速字段
 * @param props 属性
 * @returns 双档字段
 */
export const SpeedLimitProfileFields: React.FC<SpeedLimitProfileFieldsProps> = ({
  draft,
  onChange,
}: SpeedLimitProfileFieldsProps) => (
  <>
    <PanelTitle>{t("Dual speed limits")}</PanelTitle>
    <Row>
      <RowText>
        <RowLabel>{t("Low-speed mode")}</RowLabel>
        <RowHint>{t("Off, forced on, or automatic by schedule/adaptive mode")}</RowHint>
      </RowText>
      <ControlColumn>
        <DownloaderSelect
          options={TURTLE_OPTIONS}
          value={draft.turtle}
          onChange={(event) =>
            onChange({
              ...draft,
              turtle: event.target.value as TurtleState,
            })
          }
        />
      </ControlColumn>
    </Row>
    {(['base', 'alt'] as const).map((profile) => (
      <React.Fragment key={profile}>
        <Row>
          <RowText>
            <RowLabel>
              {profile === 'base' ? t("Regular download limit") : t("Low-speed download limit")}
            </RowLabel>
            <RowHint>{t("bytes/s; 0 means unlimited")}</RowHint>
          </RowText>
          <ControlColumn>
            <DownloaderInput
              type="number"
              min={0}
              aria-label={
                profile === 'base' ? t("Regular download limit") : t("Low-speed download limit")
              }
              value={String(draft[profile].download)}
              onChange={(event) =>
                onChange(
                  withProfile(draft, profile, 'download', event.target.value),
                )
              }
            />
          </ControlColumn>
        </Row>
        <Row>
          <RowText>
            <RowLabel>
              {profile === 'base' ? t("Regular upload limit") : t("Low-speed upload limit")}
            </RowLabel>
            <RowHint>{t("bytes/s; 0 inherits the regular profile")}</RowHint>
          </RowText>
          <ControlColumn>
            <DownloaderInput
              type="number"
              min={0}
              aria-label={
                profile === 'base' ? t("Regular upload limit") : t("Low-speed upload limit")
              }
              value={String(draft[profile].upload)}
              onChange={(event) =>
                onChange(
                  withProfile(draft, profile, 'upload', event.target.value),
                )
              }
            />
          </ControlColumn>
        </Row>
      </React.Fragment>
    ))}
  </>
);
