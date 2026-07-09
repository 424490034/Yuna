/**
 * 图片生成页面
 * 独立包装页面，嵌入图片生成设置组件
 */
import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { ImageGenerationSettings } from '../Settings/components/ImageGenerationSettings';

/** 页面容器 */
const PageWrapper = styled.div`
  padding: 40px;
  max-width: 1200px;
  margin: 0 auto;
  min-height: calc(100vh - 40px);
  background: ${Color.Background};
  color: ${Color.TextPrimary};
`;

/** 页面标题区域 */
const PageHeader = styled.div`
  margin-bottom: 32px;
`;

/** 页面标题 */
const Title = styled.h1`
  font-size: 28px;
  font-weight: 700;
  color: ${Color.TextColor};
  margin: 0 0 8px 0;
`;

/** 页面描述 */
const Description = styled.p`
  font-size: 14px;
  color: ${Color.TextSecondary};
  margin: 0;
`;

/** 设置卡片容器 */
const SettingsContainer = styled.div`
  background: ${Color.White};
  border-radius: 12px;
  border: 1px solid ${Color.BorderColor};
  padding: 32px;
`;

/**
 * 图片生成独立页面组件
 * 包装 ImageGenerationSettings 并提供独立页面布局
 */
export function ImageGenerationPage() {
  return (
    <PageWrapper>
      <PageHeader>
        <Title>图片生成</Title>
        <Description>
          配置与管理 AI 图片生成功能，支持 OpenAI-compatible Relay 协议
        </Description>
      </PageHeader>
      <SettingsContainer>
        <ImageGenerationSettings />
      </SettingsContainer>
    </PageWrapper>
  );
}

export default ImageGenerationPage;
