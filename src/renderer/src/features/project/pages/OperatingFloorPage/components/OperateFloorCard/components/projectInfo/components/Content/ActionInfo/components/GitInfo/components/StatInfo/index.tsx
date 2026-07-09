import React, { useEffect } from 'react';
import { useDebouncedCallback } from 'use-debounce';
import { ProjectDetail } from '../../../../../../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import { useProjectCommitStatInfo } from '../../../../../../../../../../../../../apis/git';
import styled from 'styled-components';
import { Spinner } from '../../../../../../../../../../../../../../../components/Spinner';

type CommitStatInfoProps = {
  statFilterKey: string;
  projectModel: ProjectDetail;
};

export const CommitStatInfo = ({
  statFilterKey,
  projectModel,
}: CommitStatInfoProps) => {
  const [{ data: _data, loading }, refetchStat] = useProjectCommitStatInfo();

  const debouncedFetchCommit = useDebouncedCallback(
    async () => {
      await refetchStat({
        data: {
          id: projectModel.id,
          branch: statFilterKey,
        },
      });
    },
    300,
    {
      leading: true,
      trailing: false,
    }
  );

  useEffect(() => {
    debouncedFetchCommit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statFilterKey, projectModel]);

  return (
    <Wrapper>
      <Spinner loading={loading}>
        <Content>test</Content>
      </Spinner>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
`;

const Content = styled.div`
  min-height: 400px;
`;
