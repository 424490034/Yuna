import React from 'react';
import { CommitCard } from './CommitCard';
import { CommitList } from '../../../../../../../../../../../../../../../../../main/utils/git/gitCommit';
import { Commit } from '../../../../../../../../../../../../../utils/gitCommit';
import { ProjectDetail } from '../../../../../../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import styled, { CSSProperties } from 'styled-components';
import { FontSize } from '../../../../../../../../../../../../../../../styles/FontSize';

type CommitListCardProps = {
  onQueryCommit: (hash: string, type: 'top' | 'bottom') => Commit | undefined;
  item: CommitList[];
  projectModel: ProjectDetail;
  date: string;
  commitNum: number;
  style: CSSProperties;
  id: string;
};

export const CommitListCard = ({
  style,
  onQueryCommit,
  item,
  projectModel,
  date,
  commitNum,
  id,
}: CommitListCardProps) => {
  return (
    <div style={style} id={id}>
      <HeaderDateWrapper>
        <span>{date}</span>
        <span>{commitNum} 次提交</span>
      </HeaderDateWrapper>
      {item.map((res) => {
        return (
          <CommitCard
            projectModel={projectModel}
            key={res.hash}
            data={res}
            onQueryCommit={onQueryCommit}
          />
        );
      })}
    </div>
  );
};

const HeaderDateWrapper = styled.div`
  padding: 5px 10px;
  background-color: #fafafa;
  border-bottom: 1px solid #eee;
  border-top: 1px solid #eee;
  font-size: ${FontSize.Medium};
`;
