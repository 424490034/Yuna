import { useCallback } from 'react';
import styled from 'styled-components';
import { Icon } from '../../../../../../components/General';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { CommonFilesRootOptions } from '../../pages/InternalWindowPages/CommonFilesWindow/page/consts/roots';
import { CommonFilesRootType } from '../../../../../../apis/commonFiles';

// info 常用文件弹层参数
export type CommonFilesPopoverProps = {
  onSelect: (rootType: CommonFilesRootType) => void;
};

// info 常用文件目录选择弹层
export const CommonFilesPopover = ({ onSelect }: CommonFilesPopoverProps) => {
  // info 点击常用目录
  const handleSelect = useCallback(
    (rootType: CommonFilesRootType) => {
      onSelect(rootType);
    },
    [onSelect],
  );

  return (
    <PopoverWrap>
      {CommonFilesRootOptions.map((item) => (
        <RootButton key={item.rootType} type="button" onClick={() => handleSelect(item.rootType)}>
          <Icon className="dskIcon prtclk" src={item.icon} pr width={24} menu="app" />
          <Label>{item.label}</Label>
        </RootButton>
      ))}
    </PopoverWrap>
  );
};

const PopoverWrap = styled.div`
  width: 236px;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--theme-text-primary);
  background: var(--theme-glass-bg);
  border-radius: 10px;
  backdrop-filter: var(--theme-glass-backdrop);
  box-shadow: 0 8px 24px var(--theme-shadow);
`;

const RootButton = styled.button`
  height: 38px;
  border: 0;
  border-radius: 8px;
  padding: 0 10px;
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--theme-text-primary);
  background: transparent;
  cursor: pointer;
  transition:
    background 0.18s ease,
    transform 0.18s ease;

  &:hover,
  &:focus-visible {
    background: var(--theme-bg-tertiary);
    outline: none;
  }

  &:active {
    transform: scale(0.98);
  }
`;

const Label = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
`;
