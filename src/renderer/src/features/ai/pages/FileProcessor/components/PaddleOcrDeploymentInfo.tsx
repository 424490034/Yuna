// info PaddleOCR 部署信息组件
// info 展示 PaddleOCR 部署文档链接和说明
import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { LinkOutlined } from '@ant-design/icons';

/** PaddleOCR 部署文档地址 */
export const PADDLEOCR_DEPLOYMENT_URL = 'https://github.com/PaddlePaddle/PaddleOCR';

const Container = styled.div`
  padding: 12px 16px;
  background: ${Color.BackgroundSecondary};
  border-radius: 8px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

const StyledLink = styled.a`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #1677ff;
  text-decoration: none;
  &:hover {
    text-decoration: underline;
  }
`;

const PaddleOcrDeploymentInfo: React.FC = () => {
  return (
    <Container>
      <span>部署 PaddleOCR 服务后在此配置远程连接，</span>
      <StyledLink
        href={PADDLEOCR_DEPLOYMENT_URL}
        target="_blank"
        rel="noreferrer"
      >
        <LinkOutlined />
        查看部署文档
      </StyledLink>
    </Container>
  );
};

export default PaddleOcrDeploymentInfo;