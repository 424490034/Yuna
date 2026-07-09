import React from 'react';
import { Button, Flex } from 'antd';

type MediaSenderFooterProps = {
  providerNode: React.ReactNode;
  modelNode?: React.ReactNode;
  actionNode: React.ReactNode;
  rightActionNode: React.ReactNode;
  leftExtraNode?: React.ReactNode;
  modelConfigDisabled?: boolean;
  onModelConfigClick?: () => void;
  loading: boolean;
  enhanceLoading: boolean;
  onEnhance: () => void;
};

export const MediaSenderFooter: React.FC<MediaSenderFooterProps> = ({
  providerNode,
  modelNode,
  actionNode,
  rightActionNode,
  leftExtraNode,
  modelConfigDisabled,
  onModelConfigClick,
  loading,
  enhanceLoading,
  onEnhance,
}) => {
  return (
    <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
      <Flex align="center" gap={8}>
        {providerNode}
        {modelNode}
        {leftExtraNode}
        {!modelConfigDisabled && (
          <Button onClick={onModelConfigClick} disabled={loading}>
            模型配置
          </Button>
        )}

        <Button
          onClick={onEnhance}
          disabled={loading || enhanceLoading}
          loading={enhanceLoading}
        >
          提示词增强
        </Button>
      </Flex>
      <Flex align="center">
        <div style={{ display: 'none' }}>{actionNode}</div>
        {rightActionNode}
      </Flex>
    </Flex>
  );
};
