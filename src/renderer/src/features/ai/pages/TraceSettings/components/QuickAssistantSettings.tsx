// info 快捷助手设置页面
import React, { useState, useCallback } from 'react';
import styled from 'styled-components';
import { Card, Switch, Select, Input, Button, message, Space } from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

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

const PreviewCard = styled(Card)`
  .ant-card-body {
    padding: 16px;
  }
  margin-top: 8px;
`;

const HotkeyInput = styled(Input)`
  width: 200px;
`;

/** 快捷助手设置内容组件 */
export const QuickAssistantSettings: React.FC = () => {
  const [quickEnabled, setQuickEnabled] = useState(false);
  const [selectionEnabled, setSelectionEnabled] = useState(false);
  const [quickHotkey, setQuickHotkey] = useState('Alt+Space');
  const [autoStart, setAutoStart] = useState(false);
  const [clipboardOnStart, setClipboardOnStart] = useState(false);
  const [defaultModel, setDefaultModel] = useState('claude-sonnet-4');

  const handleSave = useCallback(() => {
    message.success('快捷助手配置已保存');
  }, []);

  return (
    <Wrapper>
      <SectionTitle>快捷助手</SectionTitle>
      <SectionDesc>配置系统托盘快捷 AI 助手，随时随地快速提问</SectionDesc>

      <Row>
        <RowLabel>
          <RowName>启用快捷助手</RowName>
          <RowDesc>开启后可在系统托盘中快速启动 AI 助手窗口</RowDesc>
        </RowLabel>
        <Switch checked={quickEnabled} onChange={setQuickEnabled} />
      </Row>

      <Row>
        <RowLabel>
          <RowName>全局快捷键</RowName>
          <RowDesc>设置唤出快捷助手的快捷键</RowDesc>
        </RowLabel>
        <HotkeyInput
          value={quickHotkey}
          onChange={(e) => setQuickHotkey(e.target.value)}
          placeholder="输入快捷键"
        />
      </Row>

      <Row>
        <RowLabel>
          <RowName>开机自启</RowName>
          <RowDesc>系统启动时自动运行快捷助手</RowDesc>
        </RowLabel>
        <Switch checked={autoStart} onChange={setAutoStart} />
      </Row>

      <Row>
        <RowLabel>
          <RowName>启动时读取剪贴板</RowName>
          <RowDesc>打开快捷助手窗口时自动读取剪贴板内容</RowDesc>
        </RowLabel>
        <Switch checked={clipboardOnStart} onChange={setClipboardOnStart} />
      </Row>

      <Row>
        <RowLabel>
          <RowName>默认模型</RowName>
          <RowDesc>快捷助手使用的默认对话模型</RowDesc>
        </RowLabel>
        <Select
          value={defaultModel}
          onChange={setDefaultModel}
          style={{ width: 200 }}
          options={[
            { label: 'Claude Sonnet 4', value: 'claude-sonnet-4' },
            { label: 'GPT-4o', value: 'gpt-4o' },
            { label: 'Gemini 2.5 Pro', value: 'gemini-2.5-pro' },
          ]}
        />
      </Row>

      <SectionTitle style={{ marginTop: 8 }}>划词助手</SectionTitle>
      <SectionDesc>选中文本时弹出 AI 辅助工具栏</SectionDesc>

      <Row>
        <RowLabel>
          <RowName>启用划词助手</RowName>
          <RowDesc>选中文本后自动弹出 AI 操作工具栏</RowDesc>
        </RowLabel>
        <Switch checked={selectionEnabled} onChange={setSelectionEnabled} />
      </Row>

      {selectionEnabled && (
        <PreviewCard title="划词操作" size="small">
          <Space direction="vertical" style={{ width: '100%' }}>
            <Select
              mode="multiple"
              placeholder="选择划词操作"
              style={{ width: '100%' }}
              defaultValue={['translate', 'summarize', 'explain']}
              options={[
                { label: '翻译', value: 'translate' },
                { label: '总结', value: 'summarize' },
                { label: '解释', value: 'explain' },
                { label: '润色', value: 'polish' },
                { label: '续写', value: 'continue' },
              ]}
            />
          </Space>
        </PreviewCard>
      )}

      <Button
        type="primary"
        onClick={handleSave}
        style={{ alignSelf: 'flex-start' }}
      >
        保存配置
      </Button>
    </Wrapper>
  );
};
