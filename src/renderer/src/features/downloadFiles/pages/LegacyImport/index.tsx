import { t } from '../../i18n';
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { PanelShell } from '../../components/Shell/PanelShell';
import { DownloaderButton } from '../../components/ui/Button';
import { Alert } from '../../components/ui/Feedback';
import { DownloaderTheme } from '../../styles/tokens';
import { ConfirmCommitModal } from './components/ConfirmCommitModal';
import { RunPanel } from './components/RunPanel';
import { SourcePanel } from './components/SourcePanel';
import { TaskTable } from './components/TaskTable';
import {
  ActionRow,
  EmptyText,
  Hint,
  Section,
  SectionTitle,
  SectionTitleRow,
} from './components/styles';
import { useLegacyImportFlow } from './hooks/useLegacyImportFlow';
import { formatLegacyError } from './utils';

/** 滚动容器 */
const Scroll = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding-bottom: 12px;
`;

/** 底部状态 */
const FooterStatus = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/**
 * 旧版任务迁移页
 * @returns 页面元素
 */
export const LegacyImportPage: React.FC = () => {
  const flow = useLegacyImportFlow();
  const selectableCount = useMemo(
    () =>
      flow.preview
        ? flow.preview.items.filter((item) => item.selectable).length
        : 0,
    [flow.preview],
  );
  const runActive =
    flow.report?.stage === 'backing-up' ||
    flow.report?.stage === 'committing';
  const disabled = flow.busy !== null || Boolean(runActive);
  return (
    <PanelShell
      title={t("Legacy task migration")}
      footer={
        <>
          <FooterStatus>
            {t("Selected")} {flow.selected.size} {t("tasks")}
            {flow.preview ? t(", {0} importable", { "0": selectableCount }) : ''}
          </FooterStatus>
          <ActionRow>
            <DownloaderButton
              size="sm"
              variant="primary"
              loading={flow.busy === 'commit'}
              disabled={
                disabled ||
                !flow.preview ||
                flow.selected.size === 0 ||
                selectableCount === 0
              }
              onClick={flow.openConfirm}
            >
              {t("Start migration")}
            </DownloaderButton>
          </ActionRow>
        </>
      }
    >
      <Scroll>
        <SourcePanel
          sourcePath={flow.sourcePath}
          onSourcePathChange={flow.setSourcePath}
          sources={flow.sources}
          rejected={flow.rejected}
          activeSource={flow.source}
          busy={
            flow.busy === 'detect' ||
            flow.busy === 'add' ||
            flow.busy === 'scan'
              ? flow.busy
              : null
          }
          onDetect={() => void flow.detectSources()}
          onAdd={() => void flow.addAndScan()}
          onRescan={() => void flow.rescan()}
          onUseSource={(source) => void flow.useSource(source)}
        />
        {flow.error ? (
          <Alert $tone="error">{formatLegacyError(flow.error)}</Alert>
        ) : null}
        {flow.preview ? (
          <Section>
            <SectionTitleRow>
              <SectionTitle>{t("Task preflight")}</SectionTitle>
              <Hint>
                {flow.preview.sourceName}
                {flow.preview.running ? t(" · Legacy app is still running") : ''}
              </Hint>
            </SectionTitleRow>
            {flow.preview.checkpointImportAvailable ? null : (
              <Alert $tone="warning">
                {t("Checkpoint import is unavailable; affected tasks restart from scratch.")}
              </Alert>
            )}
            <TaskTable
              items={flow.preview.items}
              selected={flow.selected}
              disabled={disabled}
              onToggleItem={flow.toggleItem}
              onToggleGroup={flow.toggleGroup}
            />
          </Section>
        ) : (
          <EmptyText>
            {t("No tasks scanned yet. Choose the legacy data directory and click \"Detect and scan\".")}
          </EmptyText>
        )}
        {flow.report ? (
          <RunPanel
            report={flow.report}
            busy={flow.busy === 'cancel' ? 'cancel' : null}
            activatingTaskId={flow.activatingTaskId}
            onCancel={() => void flow.cancelRun()}
            onActivate={(taskId) => void flow.activateTask(taskId)}
          />
        ) : null}
      </Scroll>
      <ConfirmCommitModal
        open={flow.confirmOpen}
        count={flow.selected.size}
        loading={flow.busy === 'commit'}
        onConfirm={() => void flow.startCommit()}
        onCancel={flow.closeConfirm}
      />
    </PanelShell>
  );
};

export default LegacyImportPage;
