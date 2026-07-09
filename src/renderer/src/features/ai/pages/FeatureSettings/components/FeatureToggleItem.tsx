// info 单个 Feature 开关组件
import React, { useCallback } from 'react';
import { Switch, Tooltip } from 'antd';
import { QuestionCircleOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

const ItemWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid ${Color.BorderColorTwo};
  background: rgba(255, 255, 255, 0.6);
  transition: all 0.2s;

  &:hover {
    border-color: ${Color.BorderPrimary};
  }
`;

const LeftSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  overflow: hidden;
`;

const NameRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const FeatureName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

const FeatureDesc = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.4;
`;

interface FeatureToggleItemProps {
  name: string;
  displayName: string;
  description: string;
  enabled: boolean;
  onToggle: (name: string, enabled: boolean) => void;
}

export const FeatureToggleItem: React.FC<FeatureToggleItemProps> = ({
  name,
  displayName,
  description,
  enabled,
  onToggle,
}) => {
  const handleChange = useCallback(
    (checked: boolean) => onToggle(name, checked),
    [name, onToggle],
  );

  return (
    <ItemWrapper>
      <LeftSection>
        <NameRow>
          <FeatureName>{displayName}</FeatureName>
          <Tooltip title={description}>
            <QuestionCircleOutlined
              style={{ fontSize: 13, color: Color.TextDesc, cursor: 'help' }}
            />
          </Tooltip>
        </NameRow>
        <FeatureDesc>{description}</FeatureDesc>
      </LeftSection>
      <Switch size="small" checked={enabled} onChange={handleChange} />
    </ItemWrapper>
  );
};
