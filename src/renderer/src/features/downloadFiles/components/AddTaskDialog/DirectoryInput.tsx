import { t } from '../../i18n';
import React from 'react';
import styled from 'styled-components';
import { FolderSelectInput } from '../../../../components/Form/FolderSelectInput';
import { DownloaderSelect } from '../ui/Form';

/** 根容器 */
const Root = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
`;

/** 目录输入容器 */
const InputWrap = styled.div`
  flex: 1;
  min-width: 0;
`;

/** 历史目录容器 */
const HistoryWrap = styled.div`
  width: 132px;
  flex-shrink: 0;

  & > select {
    width: 100%;
  }
`;

/** 目录输入属性 */
export interface DirectoryInputProps {
  /** 当前目录 */
  value?: string;
  /** 目录变更 */
  onChange?: (value?: string) => void;
  /** 历史目录 */
  history?: string[];
  /** 占位文案 */
  placeholder?: string;
}

/**
 * 带历史目录选择的目录输入
 * @param props 输入属性
 * @returns 目录输入元素
 */
export const DirectoryInput: React.FC<DirectoryInputProps> = ({
  value,
  onChange,
  history = [],
  placeholder,
}: DirectoryInputProps) => {
  const options = [
    { label: t("Recent directories"), value: '' },
    ...history.map((directory) => ({ label: directory, value: directory })),
  ];

  return (
    <Root>
      <InputWrap>
        <FolderSelectInput
          value={value}
          placeholder={placeholder}
          onChange={onChange}
        />
      </InputWrap>
      {history.length > 0 ? (
        <HistoryWrap>
          <DownloaderSelect
            options={options}
            value=""
            aria-label={t("Select recent directory")}
            onChange={(event) => {
              if (event.target.value) {
                onChange?.(event.target.value);
              }
            }}
          />
        </HistoryWrap>
      ) : null}
    </Root>
  );
};
