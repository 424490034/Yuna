import React, { useMemo } from 'react';
import { Checkbox, Input, Modal } from 'antd';
import { t } from '../../../i18n';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { formatBytes } from '../utils';
import type { MediaMergeState } from '../hooks/useMediaMerge';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  Body,
  Columns,
  EmptyText,
  ErrorText,
  Hint,
  OrderActions,
  OrderIndex,
  OrderRow,
  Section,
  SectionTitle,
  SegmentList,
  SegmentName,
  SegmentRow,
  SegmentSize,
} from './MediaMergeDialog.styles';

/** 手动合并弹窗属性 */
export interface MediaMergeDialogProps {
  /** 合并状态 */
  state: MediaMergeState;
}

/**
 * 媒体任务手动合并弹窗
 * @param props 弹窗属性
 * @returns 弹窗元素
 */
export const MediaMergeDialog: React.FC<MediaMergeDialogProps> = ({
  state,
}: MediaMergeDialogProps) => {
  // 当前窗口容器
  const { containerId } = useWindowWrapperConfigContext();

  // 已选分片名称集合
  const selectedSet = useMemo(
    () => new Set(state.selected),
    [state.selected],
  );

  // 确认按钮禁用条件
  const confirmDisabled =
    state.loadingSegments || state.submitting || state.selected.length === 0;

  return (
    <Modal
      open={Boolean(state.task)}
      title={t('Manual merge')}
      width="min(720px, calc(100% - 32px))"
      okText={t('Merge now')}
      cancelText={t('Cancel')}
      okButtonProps={{ disabled: confirmDisabled }}
      cancelButtonProps={{ disabled: state.submitting }}
      confirmLoading={state.submitting}
      mask={{ closable: !state.submitting }}
      closable={!state.submitting}
      centered
      className="dl-confirm-modal"
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
      onOk={() => void state.submit()}
      onCancel={state.close}
    >
      <Body>
        {state.loadingSegments ? (
          <EmptyText>{t('Loading segments...')}</EmptyText>
        ) : state.segments.length === 0 ? (
          <EmptyText>{t('No mergeable segments found in this task directory.')}</EmptyText>
        ) : (
          <Columns>
            <Section>
              <SectionTitle>{t('Segments')}</SectionTitle>
              <SegmentList>
                {state.segments.map((segment) => (
                  <SegmentRow key={segment.name}>
                    <Checkbox
                      checked={selectedSet.has(segment.name)}
                      disabled={state.submitting}
                      onChange={() => state.toggle(segment.name)}
                    />
                    <SegmentName title={segment.name}>
                      {segment.name}
                    </SegmentName>
                    <SegmentSize>{formatBytes(segment.size)}</SegmentSize>
                  </SegmentRow>
                ))}
              </SegmentList>
            </Section>
            <Section>
              <SectionTitle>{t('Merge order')}</SectionTitle>
              <SegmentList>
                {state.selected.length === 0 ? (
                  <EmptyText>{t('Select segments to merge')}</EmptyText>
                ) : (
                  state.selected.map((name, index) => (
                    <OrderRow key={name}>
                      <OrderIndex>{index + 1}</OrderIndex>
                      <SegmentName title={name}>{name}</SegmentName>
                      <OrderActions>
                        <DownloaderButton
                          size="xs"
                          variant="ghost"
                          disabled={state.submitting || index === 0}
                          onClick={() => state.move(name, -1)}
                        >
                          {t('Up')}
                        </DownloaderButton>
                        <DownloaderButton
                          size="xs"
                          variant="ghost"
                          disabled={
                            state.submitting ||
                            index === state.selected.length - 1
                          }
                          onClick={() => state.move(name, 1)}
                        >
                          {t('Down')}
                        </DownloaderButton>
                      </OrderActions>
                    </OrderRow>
                  ))
                )}
              </SegmentList>
            </Section>
          </Columns>
        )}
        <Section>
          <SectionTitle>{t('Output file name')}</SectionTitle>
          <Input
            value={state.filename}
            disabled={state.submitting}
            placeholder={t('Leave blank to use the default name')}
            onChange={(event) => state.setFilename(event.target.value)}
          />
          <Hint>
            {t('If the target file exists, a numbered name is used automatically.')}
          </Hint>
        </Section>
        {state.error ? <ErrorText>{state.error}</ErrorText> : null}
      </Body>
    </Modal>
  );
};
