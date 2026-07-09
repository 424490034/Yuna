import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { ProjectDetail } from '../../../../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import { GitMenuTabKeys, GitMenuTabOptions } from './consts/gitMenuTab';
import { GitButton } from '../../../../../../../../../../../../../components/ButtonList/gitButton';
import { useProjectGitInfo } from '../../../../../../../../../../../apis/git';
import { TabOption } from '../../../../../../../../../../../../../types';
import { GitInfoFilter } from './components/GitInfoFilter';
import { GitFileFolderType } from './consts/gitFileFolderType';
import { Divider } from 'antd';
import { CommitInfo } from './components/CommitInfo';
import { GitFileInfo } from './components/GitFileInfo';
import { CommitStatInfo } from './components/StatInfo';

type GitMenuInfoProps = {
  projectModel: ProjectDetail;
};

export const GitMenuInfo = ({ projectModel }: GitMenuInfoProps) => {
  const [gitMenuTabKey, setGitMenuTabKey] = useState<GitMenuTabKeys>(
    GitMenuTabKeys.File
  );

  const [FileFilterKey, setFileFilterKey] = useState<GitFileFolderType>();

  const [commitFilterKey, setCommitFilterKey] = useState<string>();

  const [{ data: gitInfo, loading: gitInfoLoading }, refreshGitInfo] =
    useProjectGitInfo();

  const handleInit = useCallback(async () => {
    await refreshGitInfo({
      data: {
        id: projectModel.id,
      },
    });

    setGitMenuTabKey(GitMenuTabKeys.File);
    setFileFilterKey(GitFileFolderType.Info);
  }, [projectModel.id, refreshGitInfo]);

  useEffect(() => {
    handleInit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectModel]);

  useEffect(() => {
    if (gitInfo && gitInfo.nowBranch && !commitFilterKey) {
      setCommitFilterKey(gitInfo.nowBranch);
    }
  }, [commitFilterKey, gitInfo]);

  const handleGitMenuTabChange = useCallback(
    (data: GitMenuTabKeys) => {
      // info 定制逻辑
      if (data === GitMenuTabKeys.Commits || data === GitMenuTabKeys.Stat) {
        setCommitFilterKey(gitInfo?.nowBranch);
      }

      setGitMenuTabKey(data);
    },
    [gitInfo?.nowBranch]
  );

  const gitOptions = useMemo(() => {
    if (gitInfo) {
      const localOption = gitInfo.localBranches || [];

      const remoteOption = gitInfo.remoteBranches || [];

      return [...localOption, ...remoteOption].map((item) => ({
        label: item.replaceAll('remotes/origin/', '远程分支: '),
        value: item,
      })) as TabOption<string>[];
    } else {
      return [];
    }
  }, [gitInfo]);

  const handleGitCommitFilter = useCallback((data: string) => {
    setCommitFilterKey(data);
  }, []);

  const handleGitFileFilter = useCallback((data: GitFileFolderType) => {
    setFileFilterKey(data);
  }, []);

  const GitComp = useMemo(() => {
    if (gitMenuTabKey) {
      return {
        [GitMenuTabKeys.File]: (
          <GitFileInfo
            fileFilterKey={FileFilterKey as GitFileFolderType}
            projectModel={projectModel}
          />
        ),
        [GitMenuTabKeys.Commits]: (
          <CommitInfo
            projectModel={projectModel}
            commitFilterKey={commitFilterKey as string}
            gitInfo={gitInfo}
            infoLoading={gitInfoLoading}
          />
        ),
        [GitMenuTabKeys.Stat]: (
          <CommitStatInfo
            projectModel={projectModel}
            statFilterKey={commitFilterKey as string}
          />
        ),
      }[gitMenuTabKey];
    }
    return <></>;
  }, [
    FileFilterKey,
    commitFilterKey,
    gitInfo,
    gitInfoLoading,
    gitMenuTabKey,
    projectModel,
  ]);
  return (
    <Wrapper>
      <TabWrapper>
        <TabControlWrapper>
          {GitMenuTabOptions.map((item) => {
            return (
              <GitButton
                key={item.value}
                checked={gitMenuTabKey === item.value}
                text={item.label}
                value={item.value}
                onClick={() => handleGitMenuTabChange(item.value)}
              />
            );
          })}
        </TabControlWrapper>
        <TabActionWrapper>
          <GitInfoFilter
            gitMenuTabKey={gitMenuTabKey}
            commitFilterKey={commitFilterKey}
            gitOptions={gitOptions}
            onGitCommitFilter={handleGitCommitFilter}
            fileFilterKey={FileFilterKey as GitFileFolderType}
            onFileFilterChange={handleGitFileFilter}
          />
        </TabActionWrapper>
      </TabWrapper>
      <Content>
        <Divider
          style={{
            margin: '12px 0',
          }}
        />
        <>{GitComp}</>
      </Content>
    </Wrapper>
  );
};

const Wrapper = styled.div``;

const TabWrapper = styled.div`
  display: flex;
  width: 100%;
`;

const TabControlWrapper = styled.div`
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
`;

const TabActionWrapper = styled.div`
  display: flex;
  gap: 8px;
  justify-content: flex-end;
  align-items: center;
`;

const Content = styled.div`
  width: 100%;
`;
