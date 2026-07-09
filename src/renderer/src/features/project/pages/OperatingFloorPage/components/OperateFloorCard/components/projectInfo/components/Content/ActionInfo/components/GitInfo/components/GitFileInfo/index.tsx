import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ProjectDetail } from '../../../../../../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import { GitFileFolderType } from '../../consts/gitFileFolderType';
import styled from 'styled-components';
import { useProjectGitFileInfo } from '../../../../../../../../../../../../../apis/git';
import { Spinner } from '../../../../../../../../../../../../../../../components/Spinner';
import { NewestCommitCard } from './NewestCommitCard';
import { Col, Row } from 'antd';
import { FontSize } from '../../../../../../../../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../../../../../../../../styles/FontWeight';
import { FileInfo } from '../../../../../../../../../../../../../../../../../main/utils/git/gitFileAndMessage';
import { Empty } from '../../../../../../../../../../../../../../../components/Empty';
import { GitFileCard } from './GitFileCard';
import { RoutePath } from './RoutePath';

type GitFileInfoProps = {
  projectModel: ProjectDetail;
  fileFilterKey: GitFileFolderType;
};

type SortListType = {
  file: FileInfo[];
  folder: FileInfo[];
};
export const GitFileInfo = ({
  projectModel,
  fileFilterKey,
}: GitFileInfoProps) => {
  const [{ data, loading }, refetch] = useProjectGitFileInfo(projectModel.id);

  const [fileList, setFileList] = useState<FileInfo[]>([]);

  const [childPath, setChildPath] = useState<string>(
    projectModel.projectLocalPath
  );

  const handleInit = useCallback(
    async (childFilePath: string) => {
      const { data } = await refetch({
        data: {
          id: projectModel.id,
          childFilePath: childFilePath,
        },
      });
      if (data.gitFile) {
        setFileList(data.gitFile);
      } else {
        setFileList([]);
      }
    },
    [projectModel.id, refetch]
  );

  useEffect(() => {
    if (fileFilterKey) {
      setChildPath(projectModel.projectLocalPath);
      handleInit(projectModel.projectLocalPath);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileFilterKey, projectModel]);

  const sortList = useMemo(() => {
    if (Array.isArray(fileList)) {
      const data = fileList.reduce(
        (acc: SortListType, item: FileInfo) => {
          if (item.isDirectory) {
            return {
              ...acc,
              folder: [...acc.folder, item],
            };
          } else {
            return {
              ...acc,
              file: [...acc.file, item],
            };
          }
        },
        { file: [], folder: [] }
      );

      return [...data.folder, ...data.file];
    }
    return [];
  }, [fileList]);

  const handleFolderChange = useCallback(
    (fileName: string) => {
      const filePath = childPath + `\\${fileName}`;

      setChildPath(filePath);

      handleInit(filePath);
    },
    [childPath, handleInit]
  );

  const handleCheckFolderChange = useCallback(
    (fileName: string) => {
      setChildPath(fileName);

      handleInit(fileName);
    },
    [handleInit]
  );
  return (
    <Wrapper>
      <Spinner loading={loading}>
        <CommitWrapper>
          {data && data?.newestCommit?.[0] && (
            <NewestCommitCard
              data={data.newestCommit[0]}
              projectModel={projectModel}
            />
          )}
          <RoutePath
            onFolderChange={handleCheckFolderChange}
            projectModel={projectModel}
            childFilePath={childPath}
          />
          <HeaderWrapper>
            <HeaderCol span={6}>文件名称</HeaderCol>
            <HeaderCol span={12}>最后提交</HeaderCol>
            <HeaderCol span={6}>最后更新</HeaderCol>
          </HeaderWrapper>
          {sortList && sortList.length > 0 ? (
            sortList.map((item, index) => {
              return (
                <GitFileCard
                  onFolderChange={handleFolderChange}
                  data={item}
                  childPath={childPath}
                  key={item.name + index}
                />
              );
            })
          ) : (
            <Empty title="未查询到文件信息" />
          )}
        </CommitWrapper>
      </Spinner>
    </Wrapper>
  );
};

const Wrapper = styled.div``;

const CommitWrapper = styled.div`
  width: 100%;
  min-height: 300px;
`;

const HeaderWrapper = styled(Row)`
  margin-top: 12px;
  background-color: #f0f0f0;
  min-height: 42px;
  color: rgb(48, 48, 48);
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Bold};
`;

const HeaderCol = styled(Col)`
  padding: 10px 16px;
`;
