// info Feature 设置页面
// info 展示所有 Feature 的开关列表，支持全局禁用/重置为默认
import React, { useCallback } from 'react';
import styled from 'styled-components';
import { Button, Switch, Tooltip, Popconfirm, Empty } from 'antd';
import { ReloadOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { FeatureToggleItem } from './components/FeatureToggleItem';
import { useFeatureSettings } from './hooks/useFeatureSettings';

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
`;

const Header = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 24px 32px 16px;
  flex-shrink: 0;
`;

const TitleSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const Title = styled.h1`
  font-size: ${FontSize.XXXXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
  margin: 0;
  line-height: 1.3;
`;

const Subtitle = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  margin: 0;
`;

const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

const GlobalToggle = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 32px;
  margin: 0 32px 12px;
  border-radius: 12px;
  border: 1px solid ${Color.BorderColorTwo};
  background: rgba(255, 255, 255, 0.5);
  flex-shrink: 0;
`;

const GlobalLabel = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${(props) => (props.color ? props.color : Color.TextColor)};
`;

const FeatureList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 0 32px 24px;
  flex: 1;
  overflow-y: auto;
`;

const WarningBanner = styled.div`
  margin: 0 32px 8px;
  padding: 10px 16px;
  border-radius: 8px;
  background: rgba(250, 173, 20, 0.1);
  border: 1px solid ${Color.Warning};
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.Small};
  color: #8b6914;
  flex-shrink: 0;
`;

export const FeatureSettingsPage: React.FC = () => {
  const {
    disableAll,
    features,
    loading,
    toggleFeature,
    setDisableAll,
    resetToDefault,
  } = useFeatureSettings();

  const handleGlobalToggle = useCallback(
    (checked: boolean) => setDisableAll(!checked),
    [setDisableAll],
  );

  return (
    <Wrapper>
      <Header>
        <TitleSection>
          <Title>Feature 设置</Title>
          <Subtitle>控制 AI 运行时的行为适配功能</Subtitle>
        </TitleSection>
        <Actions>
          <Popconfirm
            title="重置为默认"
            description="所有 Feature 将恢复为默认启用状态"
            onConfirm={resetToDefault}
            okText="确认"
            cancelText="取消"
          >
            <Button icon={<ReloadOutlined />}>重置为默认</Button>
          </Popconfirm>
        </Actions>
      </Header>

      <GlobalToggle>
        <GlobalLabel color={disableAll ? Color.TextRed : Color.TextColor}>
          {disableAll ? (
            <>
              <span style={{ color: Color.Warning }}>⚠</span>
              全局禁用（所有 Feature 已跳过）
            </>
          ) : (
            <>
              <span style={{ color: Color.Success }}>✓</span>
              全局启用（按下方开关逐项控制）
            </>
          )}
          <Tooltip title="启用全局禁用后所有 Feature 将被跳过，适用于排查兼容性问题">
            <QuestionCircleOutlined
              style={{ fontSize: 14, color: Color.TextDesc, cursor: 'help' }}
            />
          </Tooltip>
        </GlobalLabel>
        <Switch
          checked={!disableAll}
          onChange={handleGlobalToggle}
          checkedChildren="启用"
          unCheckedChildren="禁用"
        />
      </GlobalToggle>

      {disableAll && (
        <WarningBanner>
          <span>⚠</span>
          全局禁用已开启，所有 Feature 均不会生效。
        </WarningBanner>
      )}

      {loading ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Empty description="加载中..." />
        </div>
      ) : features.length === 0 ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Empty description="暂无 Feature" />
        </div>
      ) : (
        <FeatureList>
          {features.map((f) => (
            <FeatureToggleItem
              key={f.name}
              name={f.name}
              displayName={f.displayName}
              description={f.description}
              enabled={!disableAll && f.enabled}
              onToggle={toggleFeature}
            />
          ))}
        </FeatureList>
      )}
    </Wrapper>
  );
};

export default FeatureSettingsPage;
