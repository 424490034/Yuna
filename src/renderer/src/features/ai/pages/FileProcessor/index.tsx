// info 文件处理器设置页面
// info 管理 OCR 处理器的选择、配置和默认处理器设置
import React, { useState, useCallback } from 'react';
import styled from 'styled-components';
import { Button, Card, Space, Input, message, Modal } from 'antd';
import { SettingOutlined, CheckCircleOutlined, AimOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { PRESETS_FILE_PROCESSORS } from '../../../../../../shared/fileProcessingPresets';
import {
  useFileProcessorSetDefault,
  useFileProcessorConfig,
} from '../../../../apis/aiRuntime/fileProcessor';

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
  border: 1px solid ${(props) => (props.$isDefault ? Color.Success : Color.BorderColorTwo)};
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

// 处理器显示名称映射
const PROCESSOR_LABELS: Record<string, string> = {
  system: '系统 OCR',
  tesseract: 'Tesseract.js',
  'local-paddleocr': '本地 PaddleOCR',
  paddleocr: '远程 PaddleOCR API',
};

// 处理器描述映射
const PROCESSOR_DESCS: Record<string, string> = {
  system: '调用操作系统内置 OCR（macOS Vision / Windows WinRT）',
  tesseract: '开源 OCR 引擎，支持多语言，纯 JS 运行',
  'local-paddleocr': '本地 PaddleOCR PP-OCRv6 模型，需下载模型权重',
  paddleocr: '通过 API 调用云端 PaddleOCR 服务',
};

export const FileProcessorPage: React.FC = () => {
  const [defaultProcessor, setDefaultProcessor] = useState('system');
  const [configModal, setConfigModal] = useState<{ open: boolean; processorId: string }>({ open: false, processorId: '' });
  const [configValue, setConfigValue] = useState('');

  // 设置默认处理器
  const [, setDefault] = useFileProcessorSetDefault();

  // 更新配置
  const [, updateConfig] = useFileProcessorConfig();

  // 设置默认
  const handleSetDefault = useCallback(async (processorId: string) => {
    await setDefault({ data: { feature: 'image_to_text', processorId } });
    setDefaultProcessor(processorId);
    message.success('已设置为默认处理器');
  }, [setDefault]);

  // 打开配置弹窗
  const handleOpenConfig = useCallback((processorId: string) => {
    setConfigValue('');
    setConfigModal({ open: true, processorId });
  }, []);

  // 保存配置
  const handleSaveConfig = useCallback(async () => {
    let parsedConfig: Record<string, unknown>
    try {
      parsedConfig = JSON.parse(configValue || '{}')
    } catch {
      message.error('配置格式无效，请输入有效的 JSON')
      return
    }
    await updateConfig({
      data: { processorId: configModal.processorId, config: parsedConfig },
    });
    setConfigModal({ open: false, processorId: '' });
    message.success('配置已保存');
  }, [configModal, configValue, updateConfig]);

  return (
    <Wrapper>
      <Header>
        <TitleSection>
          <Title>文件处理器</Title>
          <Subtitle>选择图片文字识别的默认处理器，配置 API Key 等参数</Subtitle>
        </TitleSection>
      </Header>

      <ProcessorList>
        {PRESETS_FILE_PROCESSORS.map((processor) => {
          const isDefault = defaultProcessor === processor.id;
          return (
            <ProcessorCard key={processor.id} $isDefault={isDefault}>
              {isDefault && (
                <DefaultBadge>
                  <CheckCircleOutlined /> 默认
                </DefaultBadge>
              )}
              <ProcessorHeader>
                <ProcessorName>{PROCESSOR_LABELS[processor.id] ?? processor.id}</ProcessorName>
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
                    onClick={() => handleOpenConfig(processor.id)}
                  >
                    配置
                  </Button>
                </Space>
              </ProcessorHeader>
              <ProcessorDesc>{PROCESSOR_DESCS[processor.id] ?? processor.id}</ProcessorDesc>
            </ProcessorCard>
          );
        })}
      </ProcessorList>

      <Modal
        title={`配置 ${PROCESSOR_LABELS[configModal.processorId] ?? configModal.processorId}`}
        open={configModal.open}
        onOk={handleSaveConfig}
        onCancel={() => setConfigModal({ open: false, processorId: '' })}
        okText="保存"
        cancelText="取消"
        getContainer={document.getElementById('window-container') ?? document.body}
      >
        <Input.TextArea
          rows={4}
          value={configValue}
          onChange={(e) => setConfigValue(e.target.value)}
          placeholder='{"token": "your-api-key", "host": "https://..."}'
        />
      </Modal>
    </Wrapper>
  );
};

export default FileProcessorPage;