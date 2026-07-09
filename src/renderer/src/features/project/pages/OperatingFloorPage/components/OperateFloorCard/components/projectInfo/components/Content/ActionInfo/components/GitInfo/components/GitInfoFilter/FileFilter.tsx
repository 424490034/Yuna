import React from 'react';
import styled from 'styled-components';
import {
  GitFileFolderType,
  GitFileFolderTypeOptions,
  GitFileFolderTypeSvg,
} from '../../consts/gitFileFolderType';
import { IconPack } from '../../../../../../../../../../../../../../../components/Icon';
import { Divider } from 'antd';
import { Color } from '../../../../../../../../../../../../../../../styles/Color';

export type FileFilterProps = {
  fileFilterKey: GitFileFolderType;
  onFileFilterChange: (data: GitFileFolderType) => void;
};

export const FileFilter = ({
  fileFilterKey,
  onFileFilterChange,
}: FileFilterProps) => {
  return (
    <Wrapper>
      <FilterWrapper>
        {GitFileFolderTypeOptions.map((item, index) => {
          const svg = GitFileFolderTypeSvg[item.value];

          return (
            <div
              key={item.value}
              style={{
                display: 'flex',
              }}
            >
              <IconPack
                Comp={svg}
                key={item.value}
                color={
                  fileFilterKey === item.value
                    ? Color.Primary
                    : Color.DisableColor
                }
                style={{
                  cursor: 'pointer',
                }}
                onClick={() => onFileFilterChange(item.value)}
              />
              {index !== GitFileFolderTypeOptions.length - 1 && (
                <Divider type="vertical" />
              )}
            </div>
          );
        })}
      </FilterWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div``;

const FilterWrapper = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: flex-end;
  width: 150px;
`;
