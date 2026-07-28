// info 联网搜索设置页面
import React, { useState, useCallback, useEffect } from 'react';
import styled from 'styled-components';
import {
  Input,
  Select,
  Switch,
  Card,
  message,
  Button,
  Space,
  Spin,
} from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import {
  useWebSearchConfig,
  useWebSearchSaveConfig,
} from '../../../../../apis/aiRuntime/webSearch';
import type {
  WebSearchStoreConfig,
  WebSearchProviderConfig,
} from '../../../../../apis/aiRuntime/webSearch';

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 680px;
`;

const SectionTitle = styled.h3`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
  margin: 0 0 4px;
`;

const SectionDesc = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin: 0 0 12px;
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-radius: 8px;
  border: 1px solid ${Color.BorderColorTwo};
  background: rgba(255, 255, 255, 0.5);
`;

const RowLabel = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
`;

const RowName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

const RowDesc = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

const ProviderCard = styled(Card)`
  .ant-card-body {
    padding: 16px;
  }
`;

const ProviderHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
`;

const ProviderName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
`;

const LoadingContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 200px;
`;

/** 联网搜索设置内容组件 */
export const WebSearchSettings: React.FC = () => {
  const [{ data: configData, loading }] = useWebSearchConfig();
  const [, saveConfig] = useWebSearchSaveConfig();
  const [saving, setSaving] = useState(false);

  const [providers, setProviders] = useState<WebSearchProviderConfig[]>([]);
  const [defaultSearch, setDefaultSearch] = useState('jina');
  const [defaultFetch, setDefaultFetch] = useState('jina-reader');
  const [enabled, setEnabled] = useState(true);

  // 从后端加载配置
  useEffect(() => {
    if (configData?.data) {
      const cfg = configData.data;
      setProviders(cfg.providers);
      setDefaultSearch(cfg.defaultSearchProvider);
      setDefaultFetch(cfg.defaultFetchProvider);
      setEnabled(cfg.enabled);
    }
  }, [configData]);

  const handleApiKeyChange = useCallback((id: string, value: string) => {
    setProviders((prev) =>
      prev.map((p) => (p.id === id ? { ...p, apiKey: value } : p)),
    );
  }, []);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      const config: WebSearchStoreConfig = {
        enabled,
        defaultSearchProvider: defaultSearch,
        defaultFetchProvider: defaultFetch,
        providers,
      };
      await saveConfig({ data: config });
      message.success('搜索配置已保存');
    } finally {
      setSaving(false);
    }
  }, [enabled, defaultSearch, defaultFetch, providers, saveConfig]);

  if (loading) {
    return (
      <LoadingContainer>
        <Spin tip="加载配置中..." />
      </LoadingContainer>
    );
  }

  return (
    <Wrapper>
      <SectionTitle>联网搜索</SectionTitle>
      <SectionDesc>
        配置联网搜索服务商，AI 可在需要时自动搜索网络获取最新信息
      </SectionDesc>

      <Row>
        <RowLabel>
          <RowName>启用联网搜索</RowName>
          <RowDesc>开启后 AI 可在对话中自动搜索网络</RowDesc>
        </RowLabel>
        <Switch checked={enabled} onChange={setEnabled} />
      </Row>

      <Row>
        <RowLabel>
          <RowName>默认搜索提供商</RowName>
          <RowDesc>用于普通搜索查询的默认引擎</RowDesc>
        </RowLabel>
        <Select
          value={defaultSearch}
          onChange={setDefaultSearch}
          style={{ width: 200 }}
          options={providers
            .filter((p) => p.type === 'search')
            .map((p) => ({ label: p.name, value: p.id }))}
        />
      </Row>

      <Row>
        <RowLabel>
          <RowName>默认抓取提供商</RowName>
          <RowDesc>用于网页内容抓取的默认引擎</RowDesc>
        </RowLabel>
        <Select
          value={defaultFetch}
          onChange={setDefaultFetch}
          style={{ width: 200 }}
          options={providers
            .filter((p) => p.type === 'fetch')
            .map((p) => ({ label: p.name, value: p.id }))}
        />
      </Row>

      <SectionTitle>搜索提供商</SectionTitle>
      <SectionDesc>管理各搜索服务的 API Key 和连接配置</SectionDesc>

      {providers.map((provider) => (
        <ProviderCard key={provider.id} size="small">
          <ProviderHeader>
            <ProviderName>{provider.name}</ProviderName>
            <Space>
              <span
                style={{ fontSize: FontSize.Small, color: Color.TextSecondary }}
              >
                {provider.type === 'search' ? '搜索' : '抓取'}
              </span>
              <Switch
                checked={provider.enabled}
                onChange={(checked) =>
                  setProviders((prev) =>
                    prev.map((p) =>
                      p.id === provider.id ? { ...p, enabled: checked } : p,
                    ),
                  )
                }
                size="small"
              />
            </Space>
          </ProviderHeader>
          <Space direction="vertical" style={{ width: '100%' }}>
            <Input
              placeholder="API Key"
              value={provider.apiKey}
              onChange={(e) => handleApiKeyChange(provider.id, e.target.value)}
              prefix="🔑"
              size="small"
            />
            <Input
              placeholder="Base URL"
              value={provider.baseUrl}
              onChange={(e) =>
                setProviders((prev) =>
                  prev.map((p) =>
                    p.id === provider.id
                      ? { ...p, baseUrl: e.target.value }
                      : p,
                  ),
                )
              }
              size="small"
            />
          </Space>
        </ProviderCard>
      ))}

      <Button
        type="primary"
        onClick={handleSave}
        loading={saving}
        style={{ alignSelf: 'flex-start' }}
      >
        保存配置
      </Button>
    </Wrapper>
  );
};
