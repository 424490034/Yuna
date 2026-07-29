/**
 * WorkspaceUnavailableBanner - 工作区不可用提示横幅
 * 当工作区目录不可访问时显示，提供重新选择工作区的入口
 */
import { useCallback } from 'react';
import { FolderOpenOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import styled from 'styled-components';

const BannerContainer = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 12px;
  border-radius: 16px;
  border: 1px solid rgba(245, 158, 11, 0.2);
  background: hsl(var(--surface-modal));
  padding: 12px 16px;
  color: hsl(35, 92%, 33%);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
  margin: 0 16px 12px;

  :global(.dark) & {
    color: hsl(35, 92%, 60%);
  }
`;

const BannerIcon = styled.span`
  margin-top: 2px;
  flex-shrink: 0;
  font-size: 16px;
  line-height: 1;
`;

const BannerContent = styled.div`
  min-width: 0;
  flex: 1;
`;

const BannerTitle = styled.p`
  margin: 0;
  font-size: 14px;
  font-weight: 500;
  line-height: 1.4;
`;

const BannerDescription = styled.p`
  margin: 4px 0 0;
  font-size: 14px;
  opacity: 0.8;
  word-break: break-all;
  line-height: 1.4;
`;

const ChooseButton = styled(Button)`
  && {
    margin-top: 12px;
    border-color: rgba(245, 158, 11, 0.3);
    background: transparent;
    color: hsl(35, 92%, 33%);
    font-size: 13px;
    height: 28px;

    :global(.dark) & {
      color: hsl(35, 92%, 60%);
    }

    &:hover {
      background: rgba(0, 0, 0, 0.05);
      border-color: rgba(245, 158, 11, 0.5);
    }

    :global(.dark) &:hover {
      background: rgba(255, 255, 255, 0.1);
    }
  }
`;

export function WorkspaceUnavailableBanner({
  path,
  readOnly,
  onChooseWorkspace,
}: {
  path: string;
  readOnly: boolean;
  onChooseWorkspace?: () => void;
}) {
  const handleClick = useCallback(() => {
    onChooseWorkspace?.();
  }, [onChooseWorkspace]);

  return (
    <BannerContainer data-testid="workspace-unavailable-banner">
      <BannerIcon>
        <FolderOpenOutlined />
      </BannerIcon>
      <BannerContent>
        <BannerTitle>工作区不可用</BannerTitle>
        <BannerDescription>
          {readOnly
            ? `工作区路径 ${path} 不可访问，请在设置中配置新的工作区目录。`
            : `工作区路径 ${path} 不可访问，请选择其他可用的工作区目录。`}
        </BannerDescription>
        {!readOnly && onChooseWorkspace && (
          <ChooseButton
            type="default"
            size="small"
            icon={<FolderOpenOutlined />}
            onClick={handleClick}
          >
            选择其他工作区
          </ChooseButton>
        )}
      </BannerContent>
    </BannerContainer>
  );
}