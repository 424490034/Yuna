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
    <PanelTitle>双档限速</PanelTitle>
    <Row>
      <RowText>
        <RowLabel>低速模式</RowLabel>
        <RowHint>关闭、强制开启或按日程/自适应自动切换</RowHint>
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
              {profile === 'base' ? '常规下载限速' : '低速下载限速'}
            </RowLabel>
            <RowHint>字节/秒，0 表示不限速</RowHint>
          </RowText>
          <ControlColumn>
            <DownloaderInput
              type="number"
              min={0}
              aria-label={
                profile === 'base' ? '常规下载限速' : '低速下载限速'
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
              {profile === 'base' ? '常规上传限速' : '低速上传限速'}
            </RowLabel>
            <RowHint>字节/秒，0 表示继承常规档位</RowHint>
          </RowText>
          <ControlColumn>
            <DownloaderInput
              type="number"
              min={0}
              aria-label={
                profile === 'base' ? '常规上传限速' : '低速上传限速'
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
