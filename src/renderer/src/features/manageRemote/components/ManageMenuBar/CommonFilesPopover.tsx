import { useCallback } from 'react';
import styled from 'styled-components';
import { ManageIcon } from '../ManageDock/ManageIcon';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { CommonFilesRootType } from '../../../../apis/commonFiles';

// info 常用目录入口配置类型
type CommonFilesRootOption = {
  rootType: CommonFilesRootType;
  label: string;
  icon: string;
};

// info 常用目录入口列表
const CommonFilesRootOptions: CommonFilesRootOption[] = [
  { rootType: 'desktop' as CommonFilesRootType, label: '桌面', icon: 'win/desk' },
  { rootType: 'downloads' as CommonFilesRootType, label: '下载', icon: 'win/down' },
  { rootType: 'documents' as CommonFilesRootType, label: '文档', icon: 'win/docs' },
  { rootType: 'music' as CommonFilesRootType, label: '音乐', icon: 'win/music' },
  { rootType: 'pictures' as CommonFilesRootType, label: '图片', icon: 'win/pics' },
  { rootType: 'videos' as CommonFilesRootType, label: '视频', icon: 'win/vid' },
];

// info 常用文件弹层参数
export type CommonFilesPopoverProps = {
  onSelect: (rootType: CommonFilesRootType) => void;
};

// info 常用文件目录选择弹层
export const CommonFilesPopover = ({ onSelect }: CommonFilesPopoverProps) => {
  // info 点击常用目录回调
  const handleSelect = useCallback(
    (rootType: CommonFilesRootType) => {
      onSelect(rootType);
    },
    [onSelect],
  );

  return (
    <PopoverWrap>
      {CommonFilesRootOptions.map((item) => (
        <RootButton
          key={item.rootType}
          type="button"
          onClick={() => handleSelect(item.rootType)}
        >
          <ManageIcon className="dskIcon prtclk" src={item.icon} width={24} menu="app" />
          <Label>{item.label}</Label>
        </RootButton>
      ))}
    </PopoverWrap>
  );
};

// info 弹层容器样式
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

// info 目录按钮样式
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

// info 目录标签样式
const Label = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
`;
