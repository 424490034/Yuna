import { t } from '../../../i18n';
import React from 'react';
import styled from 'styled-components';
import type { SpeedLimitSettings } from '../../../../../apis/aria2/speedLimit';
import {
  DownloaderInput,
  DownloaderSwitch,
} from '../../../components/ui/Form';
import { DownloaderTheme } from '../../../styles/tokens';
import {
  ControlColumn,
  PanelTitle,
  Row,
  RowHint,
  RowLabel,
  RowText,
} from './PanelStyles';
import { WEEKDAYS, withAuto } from './speedLimitPanelUtils';

/** 星期按钮 */
const DayButton = styled.button<{ $active: boolean }>`
  min-width: 30px;
  height: 28px;
  border-radius: 6px;
  border: 1px solid
    ${(props) => (props.$active ? 'var(--dl-primary)' : 'var(--dl-border)')};
  background: ${(props) =>
    props.$active
      ? 'color-mix(in srgb, var(--dl-primary) 12%, transparent)'
      : 'transparent'};
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;
`;

/** 星期按钮组 */
const DayRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
`;

/** 自动触发字段属性 */
export interface SpeedLimitAutoFieldsProps {
  /** 当前设置 */
  draft: SpeedLimitSettings;
  /** 设置变更 */
  onChange: (next: SpeedLimitSettings) => void;
  /** 切换星期 */
  onToggleDay: (day: number) => void;
}

/**
 * 自动触发字段
 * @param props 属性
 * @returns 自动触发字段
 */
export const SpeedLimitAutoFields: React.FC<SpeedLimitAutoFieldsProps> = ({
  draft,
  onChange,
  onToggleDay,
}: SpeedLimitAutoFieldsProps) => {
  const daySet = new Set(draft.auto.schedule.days);
  return (
    <>
      <PanelTitle>{t("Auto trigger")}</PanelTitle>
      <Row>
        <RowText>
          <RowLabel>{t("Enable speed limit schedule")}</RowLabel>
          <RowHint>{t("Supports overnight ranges; leave weekdays empty for every day")}</RowHint>
        </RowText>
        <ControlColumn>
          <DownloaderSwitch
            checked={draft.auto.schedule.enabled}
            ariaLabel={t("Enable speed limit schedule")}
            onChange={(checked) =>
              onChange(
                withAuto(draft, {
                  schedule: { enabled: checked },
                }),
              )
            }
          />
        </ControlColumn>
      </Row>
      <Row>
        <RowText>
          <RowLabel>{t("Time range")}</RowLabel>
          <RowHint>{t("HH:mm; identical start and end disables the schedule")}</RowHint>
        </RowText>
        <ControlColumn>
          <DownloaderInput
            value={draft.auto.schedule.from}
            aria-label={t("Schedule start time")}
            onChange={(event) =>
              onChange(
                withAuto(draft, {
                  schedule: { from: event.target.value },
                }),
              )
            }
          />
          <DownloaderInput
            value={draft.auto.schedule.to}
            aria-label={t("Schedule end time")}
            onChange={(event) =>
              onChange(
                withAuto(draft, {
                  schedule: { to: event.target.value },
                }),
              )
            }
          />
        </ControlColumn>
      </Row>
      <Row>
        <RowText>
          <RowLabel>{t("Active weekdays")}</RowLabel>
          <RowHint>{t("Empty selection means every day")}</RowHint>
        </RowText>
        <ControlColumn>
          <DayRow>
            {WEEKDAYS.map((label, index) => (
              <DayButton
                key={label}
                type="button"
                $active={daySet.has(index)}
                aria-label={t("Weekday {0}", { "0": label })}
                onClick={() => onToggleDay(index)}
              >
                {label}
              </DayButton>
            ))}
          </DayRow>
        </ControlColumn>
      </Row>
      <Row>
        <RowText>
          <RowLabel>{t("Enable adaptive speed limits")}</RowLabel>
          <RowHint>{t("Use a safe cap based on link capacity and available bandwidth percentage")}</RowHint>
        </RowText>
        <ControlColumn>
          <DownloaderSwitch
            checked={draft.auto.adaptive.enabled}
            ariaLabel={t("Enable adaptive speed limits")}
            onChange={(checked) =>
              onChange(
                withAuto(draft, {
                  adaptive: { enabled: checked },
                }),
              )
            }
          />
        </ControlColumn>
      </Row>
      <Row>
        <RowText>
          <RowLabel>{t("Link download / upload capacity")}</RowLabel>
          <RowHint>{t("bytes/s; fill from historical peak or a speed test")}</RowHint>
        </RowText>
        <ControlColumn>
          <DownloaderInput
            type="number"
            min={0}
            value={String(draft.auto.adaptive.linkDown)}
            aria-label={t("Link download capacity")}
            onChange={(event) =>
              onChange(
                withAuto(draft, {
                  adaptive: {
                    linkDown: Math.max(0, Number(event.target.value) || 0),
                  },
                }),
              )
            }
          />
          <DownloaderInput
            type="number"
            min={0}
            value={String(draft.auto.adaptive.linkUp)}
            aria-label={t("Link upload capacity")}
            onChange={(event) =>
              onChange(
                withAuto(draft, {
                  adaptive: {
                    linkUp: Math.max(0, Number(event.target.value) || 0),
                  },
                }),
              )
            }
          />
        </ControlColumn>
      </Row>
      <Row>
        <RowText>
          <RowLabel>{t("Available bandwidth percentage")}</RowLabel>
          <RowHint>{t("1-100, default 80%")}</RowHint>
        </RowText>
        <ControlColumn>
          <DownloaderInput
            type="number"
            min={1}
            max={100}
            value={String(draft.auto.adaptive.headroomPercent)}
            aria-label={t("Available bandwidth percentage")}
            onChange={(event) =>
              onChange(
                withAuto(draft, {
                  adaptive: {
                    headroomPercent: Math.min(
                      100,
                      Math.max(1, Number(event.target.value) || 80),
                    ),
                  },
                }),
              )
            }
          />
        </ControlColumn>
      </Row>
    </>
  );
};
