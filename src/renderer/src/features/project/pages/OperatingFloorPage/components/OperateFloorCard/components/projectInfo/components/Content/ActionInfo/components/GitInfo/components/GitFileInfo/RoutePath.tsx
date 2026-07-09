import React, { useCallback, useMemo } from 'react';
import { ProjectDetail } from '../../../../../../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import styled from 'styled-components';
import { FontSize } from '../../../../../../../../../../../../../../../styles/FontSize';

type RoutePathProps = {
  projectModel: ProjectDetail;
  childFilePath: string;
  onFolderChange: (fileName: string) => void;
};

export const RoutePath = ({
  projectModel,
  childFilePath,
  onFolderChange,
}: RoutePathProps) => {
  const fileList = useMemo(() => {
    const path = childFilePath.replaceAll(
      projectModel.projectLocalPath,
      projectModel.projectName
    );

    return path.split('\\');
  }, [childFilePath, projectModel.projectLocalPath, projectModel.projectName]);

  const handleFolder = useCallback(
    (itemIndex: number) => {
      if (itemIndex === 0) {
        onFolderChange(projectModel.projectLocalPath);
        return;
      }
      const filePath = fileList.slice(1, itemIndex + 1).join('\\');

      onFolderChange(projectModel.projectLocalPath + `\\${filePath}`);
    },
    [fileList, onFolderChange, projectModel.projectLocalPath]
  );
  return (
    <Wrapper>
      {fileList.map((item, index) => {
        const isNotEnd = index !== fileList.length - 1;
        return (
          <span key={item + index}>
            <span
              onClick={isNotEnd ? () => handleFolder(index) : undefined}
              className={isNotEnd ? 'cursor-pointer' : ''}
            >
              {item}
            </span>
            {index !== fileList.length - 1 && (
              <span
                style={{
                  margin: '0 8px',
                }}
              >
                \
              </span>
            )}
          </span>
        );
      })}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  display: flex;
  min-height: 30px;
  align-items: center;
  font-size: ${FontSize.Large};
  color: #303030;
`;
