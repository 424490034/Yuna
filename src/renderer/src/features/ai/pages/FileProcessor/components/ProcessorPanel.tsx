// info 处理器详情面板组件
// info 显示处理器的详细配置，包括 apiHost、modelId、API Key 等

import React, { useState, useCallback } from 'react';
import styled from 'styled-components';
import { Button, Input, Tag, Divider, message } from 'antd';
import {
  CheckCircleOutlined,
  CheckCircleFilled,
  AimOutlined,
  KeyOutlined,
  LinkOutlined,
  ApiOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { ProcessorAvatar } from './ProcessorAvatar';
import { ProcessorCapabilityTag } from './ProcessorCapabilityTag';
import { TesseractLanguageConfig } from './TesseractLanguageConfig';
import PaddleOcrModelSettings from './PaddleOcrModelSettings';
import PaddleOcrDeploymentInfo from './PaddleOcrDeploymentInfo';
import { FileProcessingApiKeyList } from './FileProcessingApiKeyList';
import { ProcessorJobTest } from './ProcessorJobTest';

const Panel = styled.div`
  padding: 24px;
  overflow-y: auto;
  height: 100%;
`;

const HeaderSection = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 24px;
`;

const HeaderInfo = styled.div`
  flex: 1;
`;

const ProcessorName = styled.h2`
  font-size: ${FontSize.XXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
  margin: 0 0 4px;
  display: flex;
  align-items: center;
  gap: 8px;
`;

const ProcessorDescription = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  margin: 0;
`;

const MetaRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  flex-wrap: wrap;
`;

const TypeTag = styled(Tag)<{ $type: string }>`
  margin: 0;
  ${(props) =>
    props.$type === 'api'
      ? `background: #e6f7ff; border-color: #91d5ff; color: #1890ff;`
      : `background: #f6ffed; border-color: #b7eb8f; color: #52c41a;`}
`;

const AvailabilityBadge = styled.span<{ $available: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.Small};
  color: ${(props) => (props.$available ? Color.Success : Color.TextSecondary)};
`;

const ConfigSection = styled.div`
  margin-bottom: 20px;
`;

const ConfigLabel = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  margin-bottom: 8px;
  display: flex;
  align-items: center;
  gap: 6px;
`;

const ConfigHint = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin: 4px 0 0;
`;

const StyledInput = styled(Input)`
  max-width: 480px;
`;

const ActionBar = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding-top: 16px;
  border-top: 1px solid ${Color.BorderColorTwo};
  margin-top: 24px;
`;

// 结构化状态卡片（用于 local-paddleocr / system）
const StatusCard = styled.div`
  padding: 12px 16px;
  background: #f6ffed;
  border: 1px solid #b7eb8f;
  border-radius: 8px;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 20px;
`;

const StatusCardIcon = styled(CheckCircleFilled)`
  color: #52c41a;
  font-size: 14px;
  margin-top: 2px;
  flex-shrink: 0;
`;

const StatusCardContent = styled.div`
  flex: 1;
`;

const StatusCardTitle = styled.div`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: #52c41a;
  margin-bottom: 4px;
`;

const StatusCardDescription = styled.p`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  margin: 0;
`;

/** 校验 API Host URL 格式 */
function validateApiHost(apiHost: string): boolean {
  if (!apiHost || !apiHost.trim()) {
    return true;
  }
  try {
    new URL(apiHost);
    return true;
  } catch {
    return false;
  }
}

/** 判断 system 是否支持语言配置（仅 Windows） */
function isSystemLanguageConfigSupported(): boolean {
  return navigator.platform.toLowerCase().includes('win')
}

interface ProcessorPanelProps {
  processor: {
    id: string;
    displayName: string;
    description: string;
    type: string;
    capabilities: Array<{
      feature: string;
      inputs: string[];
      output: string;
      apiHost?: string;
      modelId?: string;
      config?: {
        apiKey?: boolean;
        apiHost?: boolean;
        modelId?: boolean;
        languages?: string[];
      };
    }>;
  };
  isDefault: boolean;
  available: boolean;
  overrides?: {
    apiKeys?: string[];
    capabilities?: Record<string, { apiHost?: string; modelId?: string }>;
    options?: Record<string, unknown>;
  };
  onSetDefault: (id: string) => void;
  onSaveApiKeys: (id: string, keys: string[]) => Promise<void>;
  onSaveCapabilityOverride: (id: string, feature: string, override: { apiHost?: string; modelId?: string }) => Promise<void>;
  onSaveLanguages: (id: string, langs: string[]) => Promise<void>;
}

export const ProcessorPanel: React.FC<ProcessorPanelProps> = ({
  processor,
  isDefault,
  available,
  overrides,
  onSetDefault,
  onSaveApiKeys,
  onSaveCapabilityOverride,
  onSaveLanguages,
}) => {
  const [apiKeyListOpen, setApiKeyListOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // 获取所有 features
  const features = processor.capabilities.map((c) => c.feature);

  // 获取第一个 API 能力来显示 apiHost/modelId
  const apiCapability = processor.capabilities.find((c) => c.config?.apiKey || c.config?.apiHost || c.config?.modelId);

  // 获取当前 apiHost 和 modelId
  const currentApiHost = overrides?.capabilities?.[apiCapability?.feature ?? '']?.apiHost ?? apiCapability?.apiHost ?? '';
  const currentModelId = overrides?.capabilities?.[apiCapability?.feature ?? '']?.modelId ?? apiCapability?.modelId ?? '';

  /** 保存 apiHost（含 URL 校验） */
  const handleApiHostChange = useCallback(
    async (value: string) => {
      if (!apiCapability) return;
      // 校验 URL 格式
      if (!validateApiHost(value)) {
        message.warning('API 地址格式无效，请输入有效的 URL');
        return;
      }
      setSaving(true);
      try {
        await onSaveCapabilityOverride(processor.id, apiCapability.feature, {
          apiHost: value || undefined,
          modelId: currentModelId || undefined,
        });
        message.success('apiHost 已更新');
      } finally {
        setSaving(false);
      }
    },
    [processor.id, apiCapability, currentModelId, onSaveCapabilityOverride],
  );

  /** 保存 modelId */
  const handleModelIdChange = useCallback(
    async (value: string) => {
      if (!apiCapability) return;
      setSaving(true);
      try {
        await onSaveCapabilityOverride(processor.id, apiCapability.feature, {
          apiHost: currentApiHost || undefined,
          modelId: value || undefined,
        });
        message.success('Model ID 已更新');
      } finally {
        setSaving(false);
      }
    },
    [processor.id, apiCapability, currentApiHost, onSaveCapabilityOverride],
  );

  /** 保存 API Keys */
  const handleSaveApiKeys = useCallback(
    async (keys: string[]) => {
      await onSaveApiKeys(processor.id, keys);
      setApiKeyListOpen(false);
      message.success('API Key 已更新');
    },
    [processor.id, onSaveApiKeys],
  );

  /** 保存语言配置 */
  const handleLanguagesChange = useCallback(
    async (langs: string[]) => {
      await onSaveLanguages(processor.id, langs);
      message.success('语言配置已更新');
    },
    [processor.id, onSaveLanguages],
  );

  /** 判断是否支持语言配置（system 仅 Windows 支持） */
  const supportsLanguageConfig = processor.id === 'tesseract' || (processor.id === 'system' && isSystemLanguageConfigSupported());

  /** 获取 apiKeyWebsite 链接 */
  const getApiKeyWebsite = (): string | undefined => {
    switch (processor.id) {
      case 'paddleocr':
        return 'https://aistudio.baidu.com/paddleocr/';
      case 'mineru':
        return 'https://mineru.net/apiManage';
      case 'doc2x':
        return 'https://open.noedgeai.com/apiKeys';
      case 'mistral':
        return 'https://mistral.ai/api-keys';
      default:
        return undefined;
    }
  };

  return (
    <Panel>
      {/* 头部信息 */}
      <HeaderSection>
        <ProcessorAvatar icon={processor.id === 'tesseract' ? '📖' : processor.id === 'system' ? '⚙️' : processor.id === 'paddleocr' ? '🔤' : processor.id === 'local-paddleocr' ? '💻' : processor.id === 'ovocr' ? '🧠' : processor.id === 'mineru' ? '📄' : processor.id === 'open-mineru' ? '📄' : processor.id === 'doc2x' ? '📝' : processor.id === 'mistral' ? '🔮' : '🔓'} size={48} available={available} />
        <HeaderInfo>
          <ProcessorName>
            {processor.displayName}
            {isDefault && (
              <Tag icon={<CheckCircleOutlined />} color="success">
                默认
              </Tag>
            )}
          </ProcessorName>
          <ProcessorDescription>{processor.description}</ProcessorDescription>
          <MetaRow>
            <TypeTag $type={processor.type}>
              {processor.type === 'api' ? 'API 服务' : '内置引擎'}
            </TypeTag>
            {features.map((feature) => (
              <ProcessorCapabilityTag key={feature} feature={feature} />
            ))}
            <AvailabilityBadge $available={available}>
              <CheckCircleOutlined />
              {available ? '可用' : '不可用'}
            </AvailabilityBadge>
          </MetaRow>
        </HeaderInfo>
      </HeaderSection>

      <Divider style={{ margin: '0 0 20px' }} />

      {/* API 类型处理器配置 */}
      {processor.type === 'api' && apiCapability && (
        <>
          {/* API Key 管理 */}
          {apiCapability.config?.apiKey && (
            <ConfigSection>
              <ConfigLabel>
                <KeyOutlined /> API Key
              </ConfigLabel>
              <Button
                icon={<KeyOutlined />}
                onClick={() => setApiKeyListOpen(true)}
              >
                管理 API Key（{(overrides?.apiKeys ?? []).length} 个）
              </Button>
              <ConfigHint>点击管理 API Key，支持添加、编辑、删除</ConfigHint>
            </ConfigSection>
          )}

          {/* apiHost 输入 */}
          {apiCapability.config?.apiHost && (
            <ConfigSection>
              <ConfigLabel>
                <LinkOutlined /> API 地址
              </ConfigLabel>
              <StyledInput
                defaultValue={currentApiHost}
                onBlur={(e) => handleApiHostChange(e.target.value)}
                onPressEnter={(e) => handleApiHostChange((e.target as HTMLInputElement).value)}
                placeholder="请输入 API 地址"
                suffix={
                  currentApiHost ? (
                    <Tag color="blue" style={{ marginRight: 0 }}>
                      已配置
                    </Tag>
                  ) : null
                }
              />
              <ConfigHint>API 服务的端点地址，修改后按 Enter 或失焦保存</ConfigHint>
            </ConfigSection>
          )}

          {/* modelId 输入 */}
          {apiCapability.config?.modelId && (
            <ConfigSection>
              <ConfigLabel>
                <ApiOutlined /> 模型 ID
              </ConfigLabel>
              <StyledInput
                defaultValue={currentModelId}
                onBlur={(e) => handleModelIdChange(e.target.value)}
                onPressEnter={(e) => handleModelIdChange((e.target as HTMLInputElement).value)}
                placeholder="请输入模型 ID"
              />
              <ConfigHint>使用的模型标识，修改后按 Enter 或失焦保存</ConfigHint>
            </ConfigSection>
          )}
        </>
      )}

      {/* PaddleOCR 部署信息 */}
      {processor.id === 'paddleocr' && (
        <ConfigSection>
          <PaddleOcrDeploymentInfo />
        </ConfigSection>
      )}

      {/* local-paddleocr 结构化状态提示 */}
      {processor.id === 'local-paddleocr' && (
        <StatusCard>
          <StatusCardIcon />
          <StatusCardContent>
            <StatusCardTitle>本地 PaddleOCR 已就绪</StatusCardTitle>
            <StatusCardDescription>
              本地 PaddleOCR 模型已安装，可直接在设备上运行图片文字识别，无需额外 API 配置。
            </StatusCardDescription>
          </StatusCardContent>
        </StatusCard>
      )}

      {/* system 结构化状态提示 */}
      {processor.id === 'system' && (
        <StatusCard>
          <StatusCardIcon />
          <StatusCardContent>
            <StatusCardTitle>系统 OCR 已可用</StatusCardTitle>
            <StatusCardDescription>
              使用操作系统内置的 OCR 能力，无需额外配置。
            </StatusCardDescription>
          </StatusCardContent>
        </StatusCard>
      )}

      {/* Tesseract / system 语言配置 */}
      {supportsLanguageConfig && (
        <ConfigSection>
          <ConfigLabel>
            <SettingOutlined /> 语言包配置
          </ConfigLabel>
          <TesseractLanguageConfig
            value={(overrides?.options?.langs as string[]) ?? []}
            onChange={handleLanguagesChange}
          />
          {processor.id === 'system' && (
            <ConfigHint>配置系统 OCR 的识别语言（仅 Windows 支持）</ConfigHint>
          )}
        </ConfigSection>
      )}

      {/* PaddleOCR 模型配置 */}
      {processor.id === 'paddleocr' && (
        <ConfigSection>
          <ConfigLabel>
            <SettingOutlined /> 模型设置
          </ConfigLabel>
          <PaddleOcrModelSettings
            ocrModelId={overrides?.capabilities?.image_to_text?.modelId}
            documentModelId={overrides?.capabilities?.document_to_markdown?.modelId}
            onOcrModelChange={async (value) => {
              await onSaveCapabilityOverride(processor.id, 'image_to_text', {
                modelId: value,
              });
              message.success('OCR 模型已更新');
            }}
            onDocumentModelChange={async (value) => {
              await onSaveCapabilityOverride(processor.id, 'document_to_markdown', {
                modelId: value,
              });
              message.success('文档模型已更新');
            }}
          />
        </ConfigSection>
      )}

      {/* 操作按钮 */}
      <ActionBar>
        {!isDefault && (
          <Button
            type="primary"
            icon={<AimOutlined />}
            onClick={() => onSetDefault(processor.id)}
            loading={saving}
          >
            设为默认
          </Button>
        )}
      </ActionBar>

      {/* 处理器测试 */}
      <ProcessorJobTest
        processorId={processor.id}
        feature={
          processor.capabilities.some((c) => c.feature === 'image_to_text')
            ? 'image_to_text'
            : 'document_to_markdown'
        }
        available={available}
      />

      {/* API Key 管理弹窗 */}
      <FileProcessingApiKeyList
        open={apiKeyListOpen}
        keys={overrides?.apiKeys ?? []}
        processorName={processor.displayName}
        apiKeyWebsite={getApiKeyWebsite()}
        onSave={handleSaveApiKeys}
        onCancel={() => setApiKeyListOpen(false)}
      />
    </Panel>
  );
};