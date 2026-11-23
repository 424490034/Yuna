import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { t } from '../../../../../i18n';
import { TrackerPreviewModal } from '../components/TrackerPreviewModal';
import type { TaskTrackerPlan } from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerPlan';
import type { TrackerHealth } from '../../../../../../../../../main/utils/aria2/tracker/types';

/** Tracker A */
const trackerA = 'udp://a.example:80/announce';
/** Tracker B */
const trackerB = 'udp://b.example:80/announce';

/** 预览计划 */
const plan: TaskTrackerPlan = {
  original: [trackerA, trackerB],
  effective: [trackerA, trackerB],
  globalEffective: [],
  blacklist: [],
  added: [],
  removed: [],
  retained: [trackerA, trackerB],
  excluded: [],
  nextTrackers: [trackerA, trackerB],
  driftCount: 0,
  requiresPause: false,
  isPrivate: false,
  privateKnown: true,
};

/** 健康记录 */
const healthMap: Record<string, TrackerHealth> = {
  [trackerA]: {
    url: trackerA,
    protocol: 'udp',
    status: 'healthy',
    lastProbeMs: 20,
    lastProbeAt: 1,
    successCount: 1,
    failCount: 0,
    successRate: 1,
  },
  [trackerB]: {
    url: trackerB,
    protocol: 'udp',
    status: 'slow',
    lastProbeMs: 900,
    lastProbeAt: 1,
    successCount: 1,
    failCount: 0,
    successRate: 1,
  },
};

/** 渲染对话框 */
const renderModal = (onApply = jest.fn()) => {
  render(
    <TrackerPreviewModal
      open
      plan={plan}
      healthMap={healthMap}
      applying={false}
      canApply={false}
      onClose={jest.fn()}
      onApply={onApply}
    />,
  );
  return onApply;
};

describe('TrackerPreviewModal', () => {
  it('展示健康状态与行数', () => {
    renderModal();

    expect(screen.getByText(t('Healthy'))).toBeInTheDocument();
    expect(screen.getByText(t('Slow'))).toBeInTheDocument();
    expect(screen.getByText(/保留\s*2\s*项/)).toBeInTheDocument();
  });

  it('移除单行后重置', () => {
    renderModal();

    fireEvent.click(
      screen.getByLabelText(`${t('Remove tracker')} ${trackerA}`),
    );

    expect(
      screen.queryByLabelText(`${t('Remove tracker')} ${trackerA}`),
    ).not.toBeInTheDocument();
    expect(screen.getByText('已移除')).toBeInTheDocument();
    expect(screen.getByText(/保留\s*1\s*项/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('重置'));

    expect(
      screen.getByLabelText(`${t('Remove tracker')} ${trackerA}`),
    ).toBeInTheDocument();
    expect(screen.getByText(/保留\s*2\s*项/)).toBeInTheDocument();
  });

  it('仅应用编辑后的列表', () => {
    const onApply = renderModal();

    fireEvent.click(
      screen.getByLabelText(`${t('Remove tracker')} ${trackerA}`),
    );
    fireEvent.click(screen.getByRole('button', { name: /应\s*用/ }));

    expect(onApply).toHaveBeenCalledWith([trackerB]);
  });

  it('全部移除后明确提示并应用空列表', () => {
    const onApply = renderModal();

    fireEvent.click(
      screen.getByLabelText(`${t('Remove tracker')} ${trackerA}`),
    );
    fireEvent.click(
      screen.getByLabelText(`${t('Remove tracker')} ${trackerB}`),
    );

    expect(
      screen.getByText(t('All trackers will be removed from this task.')),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /应\s*用/ }));

    expect(onApply).toHaveBeenCalledWith([]);
  });

  it('无变更时禁用应用', () => {
    renderModal();

    expect(
      screen.getByRole('button', { name: /应\s*用/ }),
    ).toBeDisabled();
  });
});
