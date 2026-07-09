import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { useWindowDrag } from '../../../../../hooks/useWindowDrag';
import { useDownloadFilesTabConfigContext } from '../../../providers/useDownloadFilesTabConfig';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import {
  useRestartEngine,
  useSaveSession,
} from '../../../../../apis/aria2/config';
import {
  useResumeAllTask,
  usePauseAllTask,
} from '../../../../../apis/aria2/task';

const HeaderContainer = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 15px 20px;
  border-bottom: 1px solid ${Color.BorderColor};
`;

const Title = styled.div`
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.Medium};
  flex: 1;
`;

const Actions = styled.div`
  display: flex;
`;

const ActionButton = styled.button<{ disabled?: boolean }>`
  width: 30px;
  height: 30px;
  border: none;
  background: transparent;
  cursor: pointer;
  margin-left: 5px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: ${Color.TextPrimary};

  &:hover {
    background-color: ${Color.DisableBackground};
    color: ${Color.ActionsColor};
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
`;

interface ContentHeaderProps {
  title: string;
}

export const ContentHeader: React.FC<ContentHeaderProps> = ({ title }) => {
  const { wnapp } = useDownloadFilesTabConfigContext();

  const [, { toolDrag }] = useWindowDrag({
    containerId: wnapp.icon + 'App',
    windowApp: wnapp,
  });

  const [, saveSession] = useSaveSession();
  const [{ loading: restarting }, restartEngine] = useRestartEngine({});
  const [{ loading: resuming }, resumeAllTask] = useResumeAllTask();
  const [{ loading: pausing }, pauseAllTask] = usePauseAllTask();

  const handleRestart = useCallback(async () => {
    if (restarting) return;
    // 保存当前会话，确保任务持久化
    await saveSession();
    // 重启引擎
    await restartEngine();
    // 重启后恢复所有任务
    await resumeAllTask();
  }, [restarting, saveSession, restartEngine, resumeAllTask]);

  const handleBatchPause = useCallback(async () => {
    if (pausing) return;
    await pauseAllTask();
  }, [pausing, pauseAllTask]);

  const handleBatchResume = useCallback(async () => {
    if (resuming) return;
    await resumeAllTask();
  }, [resuming, resumeAllTask]);

  const restartIcon = useMemo(() => '↻', []);
  const pauseIcon = useMemo(() => '×', []);
  const resumeIcon = useMemo(() => '▶', []);

  return (
    <HeaderContainer onMouseDown={toolDrag}>
      <Title>{title}</Title>
      <Actions
        onMouseDown={(e) => {
          e.stopPropagation();
          e.preventDefault();
        }}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
        }}
      >
        <ActionButton
          title="批量暂停"
          onClick={handleBatchPause}
          disabled={pausing}
        >
          {pauseIcon}
        </ActionButton>

        <ActionButton
          title="批量恢复"
          onClick={handleBatchResume}
          disabled={resuming}
        >
          {resumeIcon}
        </ActionButton>
        <ActionButton
          title="重启软件"
          onClick={handleRestart}
          disabled={restarting}
        >
          {restartIcon}
        </ActionButton>
        <ActionButton>☰</ActionButton>
      </Actions>
    </HeaderContainer>
  );
};
