// info 文件处理器设置页面
// info 管理 OCR 处理器的选择、配置和默认处理器设置
import React, { useMemo, useCallback } from 'react';
import styled from 'styled-components';
import { Button, Card, Space, Modal } from 'antd';
import {
  SettingOutlined,
  CheckCircleOutlined,
  AimOutlined,
} from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { PRESETS_FILE_PROCESSORS } from '../../../../../../shared/fileProcessingPresets';
import { useFileProcessor } from './hooks/useFileProcessor';
import { FeatureFilter } from './components/FeatureFilter';
import { ProcessorCapabilityTag } from './components/ProcessorCapabilityTag';
import { ApiKeyManager } from './components/ApiKeyManager';
import { TesseractLanguageConfig } from './components/TesseractLanguageConfig';
import PaddleOcrModelSettings from './components/PaddleOcrModelSettings';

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

const ProcessorList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0 32px 24px;
  flex: 1;
  overflow-y: auto;
`;

const ProcessorCard = styled(Card)<{ $isDefault?: boolean }>`
  border-radius: 12px;
  border: 1px solid
    ${(props) => (props.$isDefault ? Color.Success : Color.BorderColorTwo)};
  position: relative;
`;

const DefaultBadge = styled.div`
  position: absolute;
  top: -1px;
  right: 16px;
  background: ${Color.Success};
  color: #fff;
  font-size: 12px;
  padding: 2px 10px;
  border-radius: 0 0 8px 8px;
  display: flex;
  align-items: center;
  gap: 4px;
`;

const ProcessorHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

const ProcessorName = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

const ProcessorDesc = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin: 8px 0 0;
`;

const StatusHint = styled.span<{ $color?: string }>`
  font-size: ${FontSize.Small};
  color: ${(props) => props.$color || Color.Success};
  margin-top: 8px;
  display: inline-block;
`;

export const FileProcessorPage: React.FC = () => {
  const {
    defaultProcessor,
    activeFeature,
    configModal,
    configValue,
    setConfigValue,
    filteredProcessors,
    handleSetDefault,
    handleOpenConfig,
    handleSaveConfig,
    handleCloseConfig,
    handleFeatureChange,
  } = useFileProcessor();

  /** 解析当前配置 JSON */
  const parsedConfig = useMemo(() => {
    try {
      return JSON.parse(configValue || '{}');
    } catch {
      return {};
    }
  }, [configValue]);

  /** 当前处理器预设 */
  const currentProcessor = useMemo(
    () => PRESETS_FILE_PROCESSORS.find((p) => p.id === configModal.processorId),
    [configModal.processorId],
  );

  /** 是否需要 API Key 配置 */
  const needsApiKey = useMemo(
    () => currentProcessor?.capabilities.some((c) => c.config?.apiKey) ?? false,
    [currentProcessor],
  );

  /** 是否需要语言配置 */
  const needsLanguages = useMemo(
    () =>
      currentProcessor?.capabilities.some((c) => c.config?.languages) ?? false,
    [currentProcessor],
  );

  /** 处理 API Key 变更 */
  const handleApiKeysChange = useCallback(
    (newKeys: string[]) => {
      const updated = { ...parsedConfig, apiKeys: newKeys };
      setConfigValue(JSON.stringify(updated, null, 2));
    },
    [parsedConfig, setConfigValue],
  );

  /** 处理语言配置变更 */
  const handleLanguagesChange = useCallback(
    (newLanguages: string[]) => {
      const updated = { ...parsedConfig, languages: newLanguages };
      setConfigValue(JSON.stringify(updated, null, 2));
    },
    [parsedConfig, setConfigValue],
  );

  return (
    <Wrapper>
      <Header>
        <TitleSection>
          <Title>文件处理器</Title>
          <Subtitle>选择图片文字识别的默认处理器，配置 API Key 等参数</Subtitle>
        </TitleSection>
      </Header>

      <ProcessorList>
        <FeatureFilter value={activeFeature} onChange={handleFeatureChange} />

        {filteredProcessors.map((processor) => {
          const isDefault = defaultProcessor === processor.id;
          const features = processor.capabilities.map((c) => c.feature);
          return (
            <ProcessorCard key={processor.id} $isDefault={isDefault}>
              {isDefault && (
                <DefaultBadge>
                  <CheckCircleOutlined /> 默认
                </DefaultBadge>
              )}
              <ProcessorHeader>
                <Space>
                  <ProcessorName>{processor.displayName}</ProcessorName>
                  {features.map((feature) => (
                    <ProcessorCapabilityTag key={feature} feature={feature} />
                  ))}
                </Space>
                <Space>
                  {!isDefault && (
                    <Button
                      size="small"
                      icon={<AimOutlined />}
                      onClick={() => handleSetDefault(processor.id)}
                    >
                      设为默认
                    </Button>
                  )}
                  <Button
                    size="small"
                    icon={<SettingOutlined />}
                    onClick={() =>
                      handleOpenConfig(processor.id, processor.displayName)
                    }
                  >
                    配置
                  </Button>
                </Space>
              </ProcessorHeader>
              <ProcessorDesc>{processor.description}</ProcessorDesc>
              {processor.type === 'builtin' && (
                <StatusHint
                  $color={processor.id === 'ovocr' ? '#faad14' : undefined}
                >
                  {processor.id === 'system' && '系统 OCR 可用，无需额外配置'}
                  {processor.id === 'local-paddleocr' &&
                    '本地运行，无需 API 配置'}
                  {processor.id === 'tesseract' &&
                    '内置 OCR 引擎，无需 API 配置'}
                  {processor.id === 'ovocr' && '需配置 OpenVINO 运行时'}
                </StatusHint>
              )}
            </ProcessorCard>
          );
        })}
      </ProcessorList>

      <Modal
        title={`配置 ${configModal.processorName}`}
        open={configModal.open}
        onOk={handleSaveConfig}
        onCancel={handleCloseConfig}
        okText="保存"
        cancelText="取消"
        getContainer={
          document.getElementById('window-container') ?? document.body
        }
      >
        {needsApiKey && (
          <ApiKeyManager
            keys={
              Array.isArray(parsedConfig.apiKeys) ? parsedConfig.apiKeys : []
            }
            onChange={handleApiKeysChange}
          />
        )}
        {needsLanguages && (
          <TesseractLanguageConfig
            value={
              Array.isArray(parsedConfig.languages)
                ? parsedConfig.languages
                : []
            }
            onChange={handleLanguagesChange}
          />
        )}
        {currentProcessor?.id === 'paddleocr' && (
          <div style={{ marginTop: 16 }}>
            <PaddleOcrModelSettings
              ocrModelId={parsedConfig.ocrModelId}
              documentModelId={parsedConfig.documentModelId}
              onOcrModelChange={(value) => {
                const updated = { ...parsedConfig, ocrModelId: value };
                setConfigValue(JSON.stringify(updated, null, 2));
              }}
              onDocumentModelChange={(value) => {
                const updated = { ...parsedConfig, documentModelId: value };
                setConfigValue(JSON.stringify(updated, null, 2));
              }}
            />
          </div>
        )}
        {!needsApiKey && !needsLanguages && (
          <p>
            {currentProcessor?.type === 'builtin'
              ? '该处理器为内置引擎，无需额外配置即可使用'
              : '该处理器无需额外配置，请在下方填写 API Key 等信息'}
          </p>
        )}
      </Modal>
    </Wrapper>
  );
};

export default FileProcessorPage;
