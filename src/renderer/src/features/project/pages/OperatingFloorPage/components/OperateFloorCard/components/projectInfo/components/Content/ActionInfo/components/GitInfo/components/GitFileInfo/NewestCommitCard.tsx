import React, { useCallback, useState } from 'react';
import { Commit } from '../../../../../../../../../../../../../utils/gitCommit';
import styled from 'styled-components';
import { FontSize } from '../../../../../../../../../../../../../../../styles/FontSize';
import { Divider, Popover } from 'antd';
import { IconPack } from '../../../../../../../../../../../../../../../components/Icon';
import { CopyOne, FolderOpen, MoreTwo } from '@icon-park/react';
import { Color } from '../../../../../../../../../../../../../../../styles/Color';
import { copyText } from '../../../../../../../../../../../../../../../utils/copy';
import { useMessage } from '../../../../../../../../../../../../../../../hooks/useMessage';
import { FontWeight } from '../../../../../../../../../../../../../../../styles/FontWeight';
import { ProjectDetail } from '../../../../../../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import { CommitDiffDrawer } from '../CommitInfo/CommitDiffDrawer';
import dayjs from 'dayjs';

type NewestCommitCardProps = {
  data: Commit;
  projectModel: ProjectDetail;
};

export const NewestCommitCard = ({
  data,
  projectModel,
}: NewestCommitCardProps) => {
  const { success } = useMessage();

  const [diffOpen, setDiffOpen] = useState(false);

  const handleCopy = useCallback(() => {
    copyText(data.hash);

    success('复制成功');
  }, [data.hash, success]);

  const handleQueryDiff = useCallback(() => {
    setDiffOpen(true);
  }, []);

  const content = (
    <div
      dangerouslySetInnerHTML={{
        __html: ` ${data.message}\n ${data.messageBody}`.replaceAll(
          '\n',
          '<br />'
        ),
      }}
    ></div>
  );
  return (
    <>
      <Wrapper className="cursor-pointer">
        <Avatar>{data.authorName?.[0] || '-'}</Avatar>
        <MessageWrapper>
          {data.messageBody ? (
            <Popover content={content} placement="topLeft">
              <div style={{ display: 'flex' }}>
                {data.message}
                <IconPack
                  Comp={MoreTwo}
                  style={{
                    marginLeft: 8,
                    position: 'relative',
                    top: '2px',
                  }}
                />
              </div>
            </Popover>
          ) : (
            <div>{data.message}</div>
          )}
          <div className="committer">
            由<span className="name">{data.authorName}</span>
            创作于
            <span className="name">
              {data.commitTime.slice(
                data.commitTime.indexOf('大约') !== -1
                  ? data.commitTime.indexOf('大约') + 2
                  : 0
              )}
            </span>
            提交时间:{' '}
            {data.date ? dayjs(data.date).format('YYYY-MM-DD HH:mm:ss') : '-'}
          </div>
        </MessageWrapper>
        <ActionWrapper>
          <HashWrapper onClick={handleCopy}>
            {data.hash.slice(0, 8)}
          </HashWrapper>
          <IconWrapper
            onClick={handleCopy}
            style={{
              borderTop: '1px #bfbfbf solid',
              borderBottom: '1px #bfbfbf solid',
              borderRight: '1px #bfbfbf solid',
            }}
          >
            <IconPack Comp={CopyOne} size="14" color="#303030" />
          </IconWrapper>
          <IconWrapper
            style={{
              borderTop: '1px #bfbfbf solid',
              borderRight: '1px #bfbfbf solid',
              borderBottom: '1px #bfbfbf solid',
              borderTopRightRadius: 4,
              borderBottomRightRadius: 4,
            }}
            onClick={handleQueryDiff}
          >
            <IconPack Comp={FolderOpen} size="14" color={Color.Folder} />
          </IconWrapper>
        </ActionWrapper>
      </Wrapper>
      <Divider style={{ margin: 0 }} />
      <CommitDiffDrawer
        open={diffOpen}
        onClose={() => {
          setDiffOpen(false);
        }}
        commitData={data}
        projectModel={projectModel}
      />
    </>
  );
};

const IconWrapper = styled.div`
  background-color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  border-top-left-radius: 0;
  border-bottom-left-radius: 0;
  color: #525252;
  width: 32px;
  height: 35px;
`;

const HashWrapper = styled.div`
  width: 84px;
  height: 100%;
  display: flex;
  align-items: center;
  border-bottom-left-radius: 4px;
  border-top-left-radius: 4px;
  user-select: text;
  color: #303030;
  background-color: #fafafa;
  padding: 6px 10px;
  border: 1px #bfbfbf solid;
  font-size: ${FontSize.Medium};
  line-height: 1.5;
`;

const Wrapper = styled.div`
  font-size: 0.875rem;
  color: #303030;
  display: flex;
  align-items: center;
  white-space: nowrap;
  min-height: 62px;
  background: #fafafa;
  color: #303030;
  border: 1px solid #dbdbdb;
  border-radius: 4px;
  padding: 0 8px;
  user-select: text;
  & ::selection {
    color: #fff;
    background: #1890ff;
  }
`;

const Avatar = styled.div`
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background-color: #f4f0ff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Bold};
  margin-right: 12px;
  user-select: none;
`;

const MessageWrapper = styled.div`
  flex: 1;
  padding-right: 10px;
  white-space: normal;
  color: #303030;
  font-size: ${FontSize.Medium};

  .committer {
    color: #868686;
    .name {
      color: #303030;
      margin: 0 6px;
    }
  }
`;

const ActionWrapper = styled.div`
  margin-left: 16px;
  display: flex;
  user-select: none;
`;
