import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useDebouncedCallback } from 'use-debounce';
import { ProjectDetail } from '../../../../../../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import styled, { CSSProperties } from 'styled-components';
import { ProjectGitBasicsInfoResponse } from '../../../../../../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/git/basicsQuery';
import { Spinner } from '../../../../../../../../../../../../../../../components/Spinner';
import { useProjectCommitInfo } from '../../../../../../../../../../../../../apis/git';
import {
  Commit,
  groupCommitsByDate,
} from '../../../../../../../../../../../../../utils/gitCommit';
import dayjs from 'dayjs';
import {
  CommitsLogSize,
  CommitsLogSizeOptions,
} from '../../../../../../../../../../../../../../../../../main/utils/nodeServer/types/project/git/commitsLogSize';
import { Select } from '../../../../../../../../../../../../../../../components/Form';
import { Select as AntdSelect, Space, Input as AntdInput } from 'antd';
import { CommitListCard } from './CommitListCard';
import VirtualList from '../../../../../../../../../../../../../../../components/VList';
import { useWindowWrapperConfigContext } from '../../../../../../../../../../../../../../../providers/windowWrapperConfig';

type CommitInfoProps = {
  projectModel: ProjectDetail;
  commitFilterKey: string;
  gitInfo?: ProjectGitBasicsInfoResponse;
  infoLoading: boolean;
};

const { Option } = AntdSelect;
const { Search } = AntdInput;

export const CommitInfo = ({
  projectModel,
  infoLoading,
  commitFilterKey,
}: CommitInfoProps) => {
  const { contentWidth, contentHeight } = useWindowWrapperConfigContext();

  const [virtualHeight, setVirtualHeight] = useState(400);

  const [sizeType, setSizeType] = useState<CommitsLogSize>(CommitsLogSize.Max);

  const [{ data, loading }, refreshCommits] = useProjectCommitInfo(
    projectModel.id,
    commitFilterKey
  );

  const [searchType, setSearchType] = useState<'authorText' | 'messageText'>(
    'messageText'
  );

  const [searchText, setSearchText] = useState<string>();

  const selectBefore = (
    <Select
      value={searchType}
      onChange={(e) => {
        setSearchType(e as 'authorText' | 'messageText');
      }}
      style={{ width: '100px', border: 0 }}
      allowClear={false}
    >
      <Option value="authorText">作者</Option>
      <Option value="messageText">提交消息</Option>
    </Select>
  );

  const debouncedFetchCommit = useDebouncedCallback(
    async () => {
      let branch = {
        branch: commitFilterKey,
        size: sizeType,
      };
      if (searchText) {
        branch = {
          ...branch,
          [searchType]: searchText,
        };
      }
      await refreshCommits({
        data: {
          id: projectModel.id,
          branch,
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
    setSearchType('messageText');
    setSearchText(undefined);
    debouncedFetchCommit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commitFilterKey, projectModel]);

  const commitsList = useMemo(() => {
    if (data && data.commits) {
      return groupCommitsByDate(data.commits as Commit[]) as Commit[][];
    }
    return [];
  }, [data]);

  const handleSizeType = useCallback(
    (data: CommitsLogSize) => {
      setSizeType(data);
      setTimeout(() => {
        debouncedFetchCommit();
      }, 100);
    },
    [debouncedFetchCommit]
  );

  const handleQueryCommit = useCallback(
    (hash: string, type: 'top' | 'bottom'): Commit | undefined => {
      if (!data) {
        return;
      }
      if (type === 'top') {
        const index = data.commits.findIndex((item) => item.hash === hash);
        if (index === 0) {
          return;
        }

        return data.commits[index - 1];
      }

      if (type === 'bottom') {
        const index = data.commits.findIndex((item) => item.hash === hash);
        if (index === data.commits.length - 1) {
          return;
        }

        return data.commits[index + 1];
      }
      return;
    },
    [data]
  );

  const handleSearch = useCallback(() => {
    setTimeout(() => {
      debouncedFetchCommit();
    }, 100);
  }, [debouncedFetchCommit]);

  useEffect(() => {
    if (contentHeight !== undefined) {
      setVirtualHeight(Math.floor(contentHeight * 0.6));
    } else {
      setVirtualHeight(400);
    }
  }, [contentWidth, contentHeight]);
  return (
    <Wrapper>
      <Spinner loading={infoLoading || loading}>
        <TitleWrapper>
          <PageSelectWrapper>
            <span>
              commit 总数: {data?.commitTotal}
              <Select
                options={CommitsLogSizeOptions}
                value={sizeType}
                onChange={handleSizeType}
                style={{
                  marginLeft: 12,
                }}
              />
            </span>
          </PageSelectWrapper>
          <Space.Compact>
            <Search
              addonBefore={selectBefore}
              placeholder="查询指定提交"
              allowClear
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onSearch={handleSearch}
            />
          </Space.Compact>
        </TitleWrapper>
        <Body>
          <VirtualList
            key={`${VirtualList.length} ${virtualHeight} VirtualList`}
            height={virtualHeight}
            total={commitsList.length}
            estimateRowHeight={50}
            bufferSize={5}
            rowRenderer={(index: number, styleData: CSSProperties) => {
              const item = commitsList[index];
              if (!item) {
                return <div />;
              }
              const date = dayjs(item[0].date).format('DD MM月, MMMM');
              const commitNum = item.length;

              return (
                <CommitListCard
                  item={item}
                  onQueryCommit={handleQueryCommit}
                  projectModel={projectModel}
                  date={date}
                  commitNum={commitNum}
                  style={styleData}
                  id={`item-${index}`}
                  key={index}
                />
              );
            }}
          />
        </Body>
      </Spinner>
    </Wrapper>
  );
};

const Wrapper = styled.div``;

const TitleWrapper = styled.div`
  min-height: 35px;
  margin: 16px 0;
  display: flex;
  justify-content: space-between;
`;

const PageSelectWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const Body = styled.div``;
