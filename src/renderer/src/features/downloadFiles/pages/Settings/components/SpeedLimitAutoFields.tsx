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
      <PanelTitle>自动触发</PanelTitle>
      <Row>
        <RowText>
          <RowLabel>启用限速日程</RowLabel>
          <RowHint>支持跨午夜时段，星期留空表示每天</RowHint>
        </RowText>
        <ControlColumn>
          <DownloaderSwitch
            checked={draft.auto.schedule.enabled}
            ariaLabel="启用限速日程"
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
          <RowLabel>时段</RowLabel>
          <RowHint>HH:mm，开始与结束相同表示不生效</RowHint>
        </RowText>
        <ControlColumn>
          <DownloaderInput
            value={draft.auto.schedule.from}
            aria-label="日程开始时间"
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
            aria-label="日程结束时间"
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
          <RowLabel>生效星期</RowLabel>
          <RowHint>空选表示每天生效</RowHint>
        </RowText>
        <ControlColumn>
          <DayRow>
            {WEEKDAYS.map((label, index) => (
              <DayButton
                key={label}
                type="button"
                $active={daySet.has(index)}
                aria-label={`星期${label}`}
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
          <RowLabel>启用自适应限速</RowLabel>
          <RowHint>按链路容量与可用带宽百分比取安全上限</RowHint>
        </RowText>
        <ControlColumn>
          <DownloaderSwitch
            checked={draft.auto.adaptive.enabled}
            ariaLabel="启用自适应限速"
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
          <RowLabel>链路下载 / 上传容量</RowLabel>
          <RowHint>字节/秒，可通过历史峰值或测速填充</RowHint>
        </RowText>
        <ControlColumn>
          <DownloaderInput
            type="number"
            min={0}
            value={String(draft.auto.adaptive.linkDown)}
            aria-label="链路下载容量"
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
            aria-label="链路上传容量"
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
          <RowLabel>可用带宽百分比</RowLabel>
          <RowHint>1-100，默认 80%</RowHint>
        </RowText>
        <ControlColumn>
          <DownloaderInput
            type="number"
            min={1}
            max={100}
            value={String(draft.auto.adaptive.headroomPercent)}
            aria-label="可用带宽百分比"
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
