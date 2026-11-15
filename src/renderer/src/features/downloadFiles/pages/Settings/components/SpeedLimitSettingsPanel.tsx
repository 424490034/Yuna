import { t } from '../../../i18n';
import React, { useCallback, useEffect, useState } from 'react';
import {
  useEstimateSpeedLimitFromPeak,
  useGetSpeedLimitState,
  useRunSpeedLimitTest,
  useSetSpeedLimitProfile,
} from '../../../../../apis/aria2/speedLimit';
import type { SpeedLimitSettings } from '../../../../../apis/aria2/speedLimit';
import { useMessage } from '../../../../../hooks/useMessage';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import { formatSpeed } from '../../Downloads/utils';
import {
  Actions,
  PanelSection,
  RowHint,
  StatusCard,
  StatusLine,
} from './PanelStyles';
import { SpeedLimitStatusCard } from './SpeedLimitStatusCard';
import { SpeedLimitProfileFields } from './SpeedLimitProfileFields';
import { SpeedLimitAutoFields } from './SpeedLimitAutoFields';
import { withAuto } from './speedLimitPanelUtils';

/**
 * 限速设置面板
 * @returns 限速设置面板
 */
export const SpeedLimitSettingsPanel: React.FC = () => {
  const message = useMessage();
  const [stateResult, refetch] = useGetSpeedLimitState(true);
  const [, setProfile] = useSetSpeedLimitProfile();
  const [, estimate] = useEstimateSpeedLimitFromPeak();
  const [testResult, runTest] = useRunSpeedLimitTest();
  const [draft, setDraft] = useState<SpeedLimitSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [estimating, setEstimating] = useState(false);

  // 首次加载状态
  useEffect(() => {
    void refetch();
  }, [refetch]);

  // 初始化草稿
  useEffect(() => {
    if (stateResult.data?.settings && !draft) {
      setDraft(stateResult.data.settings);
    }
  }, [draft, stateResult.data?.settings]);

  // 保存限速
  const handleSave = useCallback(async () => {
    if (!draft) {
      return;
    }
    setSaving(true);
    try {
      await setProfile({
        data: {
          patch: {
            base: draft.base,
            alt: draft.alt,
            turtle: draft.turtle,
            auto: draft.auto,
          },
        },
      });
      await refetch();
      message.success(t("Speed limit settings saved"));
    } catch (error) {
      message.error((error as Error).message || t("Failed to save speed limit settings"));
    } finally {
      setSaving(false);
    }
  }, [draft, message, refetch, setProfile]);

  // 从历史峰值估算
  const handleEstimate = useCallback(async () => {
    if (!draft) {
      return;
    }
    setEstimating(true);
    try {
      const response = await estimate({
        data: {
          headroomPercent: draft.auto.adaptive.headroomPercent,
        },
      });
      if (!response.data?.ok) {
        message.info(response.data?.reason || t("No historical peak available"));
        return;
      }
      setDraft(response.data.state.settings);
      await refetch();
      message.success(t("Filled link capacity from historical peak"));
    } catch (error) {
      message.error((error as Error).message || t("Peak estimation failed"));
    } finally {
      setEstimating(false);
    }
  }, [draft, estimate, message, refetch]);

  // 运行测速
  const handleRunTest = useCallback(async () => {
    try {
      const response = await runTest({ data: null });
      const result = response.data;
      if (!result?.ok) {
        message.error(result?.reason || t("Speed test failed"));
        return;
      }
      message.success(
        t("Speed test complete: download {0}, upload {1}", { "0": formatSpeed(result.download), "1": formatSpeed(result.upload) }),
      );
      await refetch();
    } catch (error) {
      message.error((error as Error).message || t("Speed test failed"));
    }
  }, [message, refetch, runTest]);

  // 切换星期
  const handleToggleDay = useCallback(
    (day: number) => {
      if (!draft) {
        return;
      }
      const days = new Set(draft.auto.schedule.days);
      if (days.has(day)) {
        days.delete(day);
      } else {
        days.add(day);
      }
      setDraft(
        withAuto(draft, {
          schedule: {
            days: [...days].sort((left, right) => left - right),
          },
        }),
      );
    },
    [draft],
  );

  if (stateResult.loading && !draft) {
    return (
      <StatusCard>
        <StatusLine>
          <span>
            <Spinner $size={14} /> {t("Loading speed limit status...")}
          </span>
        </StatusLine>
      </StatusCard>
    );
  }

  const providerCount = draft?.auto.adaptive.speedTest.providers.length ?? 0;

  return (
    <PanelSection>
      <SpeedLimitStatusCard
        state={stateResult.data}
        providerCount={providerCount}
      />
      {draft ? (
        <>
          <SpeedLimitProfileFields draft={draft} onChange={setDraft} />
          <SpeedLimitAutoFields
            draft={draft}
            onChange={setDraft}
            onToggleDay={handleToggleDay}
          />
          <Actions>
            <DownloaderButton
              variant="outline"
              loading={estimating}
              onClick={() => void handleEstimate()}
            >
              {t("Estimate from historical peak")}
            </DownloaderButton>
            <DownloaderButton
              variant="outline"
              loading={testResult.loading}
              disabled={providerCount === 0}
              onClick={() => void handleRunTest()}
            >
              {t("Run speed test")}
            </DownloaderButton>
            <DownloaderButton
              variant="primary"
              loading={saving}
              onClick={() => void handleSave()}
            >
              {t("Save speed limit settings")}
            </DownloaderButton>
          </Actions>
          {providerCount === 0 ? (
            <RowHint>
              {t("No speed test provider is configured; speed tests never generate fake data.")}
            </RowHint>
          ) : null}
        </>
      ) : null}
    </PanelSection>
  );
};
