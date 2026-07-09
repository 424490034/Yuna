import React from 'react';
import { TabOption } from '../../../../../../../../../../../../../../../types';
import styled from 'styled-components';
import { Select } from '../../../../../../../../../../../../../../../components/Form';

export type GitCommitFilterProps = {
  commitFilterKey?: string;
  gitOptions: TabOption<string>[];
  onGitCommitFilter: (data: string) => void;
};

export const GitCommitFilter = ({
  commitFilterKey,
  gitOptions,
  onGitCommitFilter,
}: GitCommitFilterProps) => {
  return (
    <Wrapper>
      <Select
        value={commitFilterKey}
        options={gitOptions}
        onChange={onGitCommitFilter}
        style={{
          minWidth: 200,
        }}
        allowClear={false}
      />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;
