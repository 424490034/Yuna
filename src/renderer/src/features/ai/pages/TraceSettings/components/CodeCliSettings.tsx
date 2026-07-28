// info 编码 CLI 设置页面
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import styled from 'styled-components';
import { Card, Select, Input, Tag, Button, message, Space, Spin, Switch, Tooltip } from 'antd';
import { DownloadOutlined, PlayCircleOutlined, DeleteOutlined, SettingOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import {
  useCodeCliConfig,
  useSaveCodeCliConfig,
  useInstallCodeCliTool,
  useRemoveCodeCliTool,
  type CliToolConfig,
} from '../../../../../apis/aiRuntime/codeCli';
import { useProviderStore, type ProviderAccount } from '../../../../openclaw/stores/providers';
import { useProviderSnapshot } from '../../../../openclaw/hooks/useProviderSnapshot';
import { LaunchDialog } from './LaunchDialog';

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

const CliCard = styled(Card)`
  .ant-card-body {
    padding: 16px;
  }
`;

const CliHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
`;

const CliName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
`;

const StatusBadge = styled(Tag)<{ $status: 'installed' | 'not-installed' | 'updating' }>`
  && {
    margin: 0;
    ${({ $status }) =>
      $status === 'installed'
        ? `background: rgba(33, 201, 144, 0.1); color: #1a7a5a; border-color: rgba(33, 201, 144, 0.3);`
        : $status === 'updating'
          ? `background: rgba(250, 173, 20, 0.1); color: #b8860b; border-color: rgba(250, 173, 20, 0.3);`
          : `background: rgba(249, 96, 87, 0.06); color: #a52828; border-color: rgba(249, 96, 87, 0.2);`}
  }
`;

const ConfigRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  &:first-child {
    margin-top: 0;
  }
`;

const ConfigLabel = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  min-width: 56px;
  flex-shrink: 0;
`;

/** 编码 CLI 设置内容组件 */
export const CodeCliSettings: React.FC = () => {
  const [{ data: configData, loading }] = useCodeCliConfig();
  const [, saveConfig] = useSaveCodeCliConfig();
  const [, installTool] = useInstallCodeCliTool();
  const [, removeTool] = useRemoveCodeCliTool();

  /* 从 OpenClaw 获取 Provider 列表 */
  const { refreshSnapshot } = useProviderSnapshot();
  const accounts = useProviderStore((state) => state.accounts);
  const defaultAccountId = useProviderStore((state) => state.defaultAccountId);

  const [tools, setTools] = useState<CliToolConfig[]>([]);
  const [saving, setSaving] = useState(false);
  const [launchTool, setLaunchTool] = useState<CliToolConfig | null>(null);

  // 加载 Provider 数据
  useEffect(() => {
    refreshSnapshot();
  }, [refreshSnapshot]);

  // 从后端加载配置
  useEffect(() => {
    if (configData?.data) {
      setTools(configData.data.tools);
    }
  }, [configData]);

  // 构建 Provider 选项列表（带已配置状态标识）
  const providerOptions = useMemo(() => {
    return accounts.map((acc: ProviderAccount) => ({
      label: `${acc.label} (${acc.vendorId})${acc.model ? ` - ${acc.model}` : ''}`,
      value: acc.id,
      vendorId: acc.vendorId,
      model: acc.model || '',
    }));
  }, [accounts]);

  // 根据 providerId 查找对应的 ProviderAccount
  const findProviderAccount = useCallback(
    (providerId?: string): ProviderAccount | undefined => {
      if (!providerId) return undefined;
      return accounts.find((acc: ProviderAccount) => acc.id === providerId);
    },
    [accounts],
  );

  // 同步变更到后端
  const syncConfig = useCallback(
    async (nextTools: CliToolConfig[]) => {
      setSaving(true);
      try {
        await saveConfig({ data: { tools: nextTools, globalProvider: 'custom' } });
      } finally {
        setSaving(false);
      }
    },
    [saveConfig],
  );

  // 切换工具启用状态
  const handleToggleEnabled = useCallback(
    (toolId: string, checked: boolean) => {
      const next = tools.map((t) => (t.id === toolId ? { ...t, enabled: checked } : t));
      setTools(next);
      syncConfig(next);
    },
    [tools, syncConfig],
  );

  // 更新工具的 Provider 选择
  const handleProviderChange = useCallback(
    (toolId: string, providerId: string) => {
      const acc = findProviderAccount(providerId);
      const next = tools.map((t) =>
        t.id === toolId
          ? {
              ...t,
              providerId,
              provider: acc?.vendorId || t.provider,
              modelId: acc?.model || t.modelId,
            }
          : t,
      );
      setTools(next);
      syncConfig(next);
    },
    [tools, findProviderAccount, syncConfig],
  );

  // 更新工具的模型 ID
  const handleModelChange = useCallback(
    (toolId: string, modelId: string) => {
      const next = tools.map((t) => (t.id === toolId ? { ...t, modelId } : t));
      setTools(next);
      syncConfig(next);
    },
    [tools, syncConfig],
  );

  // 安装工具
  const handleInstall = useCallback(
    async (toolId: string) => {
      setTools((prev) => prev.map((t) => (t.id === toolId ? { ...t, status: 'updating' as const } : t)));
      try {
        await installTool({ data: { toolId } });
        setTools((prev) => prev.map((t) => (t.id === toolId ? { ...t, status: 'installed' as const, version: '1.0.0' } : t)));
        message.success('安装完成');
      } catch {
        setTools((prev) => prev.map((t) => (t.id === toolId ? { ...t, status: 'not-installed' as const } : t)));
        message.error('安装失败');
      }
    },
    [installTool],
  );

  // 移除工具
  const handleRemove = useCallback(
    async (toolId: string) => {
      try {
        await removeTool({ data: { toolId } });
        setTools((prev) =>
          prev.map((t) =>
            t.id === toolId
              ? { ...t, status: 'not-installed' as const, version: undefined, path: undefined, parameters: undefined, providerId: undefined, modelId: undefined }
              : t,
          ),
        );
        message.success('已移除');
      } catch {
        message.error('移除失败');
      }
    },
    [removeTool],
  );

  if (loading) {
    return (
      <Wrapper>
        <Spin tip="加载中..." />
      </Wrapper>
    );
  }

  return (
    <Wrapper>
      <SectionTitle>编码 CLI 工具</SectionTitle>
      <SectionDesc>管理 AI 编码助手 CLI 工具的安装和配置。每个工具需要选择一个 AI 提供商作为驱动模型。</SectionDesc>

      <Space direction="vertical" style={{ width: '100%' }}>
        {tools.map((tool) => {
          const selectedProvider = findProviderAccount(tool.providerId);
          return (
            <CliCard key={tool.id} size="small">
              <CliHeader>
                <Space>
                  <CliName>{tool.name}</CliName>
                  <StatusBadge $status={tool.status}>
                    {tool.status === 'installed' ? `已安装 ${tool.version || ''}` : tool.status === 'updating' ? '安装中...' : '未安装'}
                  </StatusBadge>
                </Space>
                <Space>
                  <Switch
                    checked={tool.enabled}
                    loading={saving}
                    onChange={(checked) => handleToggleEnabled(tool.id, checked)}
                    size="small"
                  />
                  {tool.status === 'installed' ? (
                    <>
                      <Button
                        type="primary"
                        size="small"
                        icon={<PlayCircleOutlined />}
                        onClick={() => setLaunchTool(tool)}
                      >
                        启动
                      </Button>
                      <Button
                        type="link"
                        size="small"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => handleRemove(tool.id)}
                      >
                        移除
                      </Button>
                    </>
                  ) : (
                    <Button type="link" size="small" icon={<DownloadOutlined />} onClick={() => handleInstall(tool.id)}>
                      安装
                    </Button>
                  )}
                </Space>
              </CliHeader>
              <div style={{ fontSize: FontSize.Small, color: Color.TextSecondary, marginBottom: 8 }}>{tool.description}</div>

              {/* 已安装工具：显示提供商 + 模型配置 */}
              {tool.status === 'installed' && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${Color.BorderColorTwo}` }}>
                  <ConfigRow>
                    <ConfigLabel>提供商</ConfigLabel>
                    <Select
                      value={tool.providerId || undefined}
                      onChange={(value) => handleProviderChange(tool.id, value)}
                      style={{ flex: 1 }}
                      placeholder="选择 AI 提供商"
                      allowClear
                      notFoundContent={
                        accounts.length === 0
                          ? '暂无可用提供商，请先在"模型"页面配置'
                          : undefined
                      }
                      options={[
                        ...(defaultAccountId && !tool.providerId
                          ? [{ label: '使用默认提供商', value: defaultAccountId }]
                          : []),
                        ...providerOptions,
                      ]}
                    />
                    <Tooltip title="前往模型页面配置提供商">
                      <Button
                        type="link"
                        size="small"
                        icon={<SettingOutlined />}
                        onClick={() => {
                          // 导航到模型配置页面
                          window.location.hash = '#/openclaw/models';
                        }}
                      />
                    </Tooltip>
                  </ConfigRow>
                  <ConfigRow>
                    <ConfigLabel>模型</ConfigLabel>
                    <Input
                      size="small"
                      value={tool.modelId || selectedProvider?.model || ''}
                      onChange={(e) => handleModelChange(tool.id, e.target.value)}
                      placeholder={selectedProvider?.model || '输入模型 ID（如 claude-sonnet-4-20250514）'}
                      style={{ flex: 1 }}
                    />
                  </ConfigRow>
                </div>
              )}
            </CliCard>
          );
        })}
      </Space>

      {launchTool && (
        <LaunchDialog
          tool={launchTool}
          open={!!launchTool}
          onClose={() => setLaunchTool(null)}
        />
      )}
    </Wrapper>
  );
};