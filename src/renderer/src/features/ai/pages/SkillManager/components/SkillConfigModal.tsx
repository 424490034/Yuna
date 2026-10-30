// info Skill 配置弹窗（环境变量 / API Key 编辑）
import React, { useCallback, useState, useEffect } from 'react';
import { Input, Button, message, Alert } from 'antd';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useSkillConfigSet } from '../../../../openclaw/apis/skill';
import type { SkillItem } from '../../../../../apis/aiRuntime/skillManager';

// info 内容容器
const ContentWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
`;

// info 可滚动内容区域（最大高度400px，超出滚动）
const ScrollableBody = styled.div`
  max-height: 400px;
  overflow-y: auto;
  padding-right: 4px;
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// info 底部固定操作区域
const FooterActions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid ${Color.BorderColorTwo};
  flex-shrink: 0;
`;

// info 标签
const FormLabel = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  margin-bottom: 4px;
`;

// info 提示
const Hint = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
`;

// info Props
interface SkillConfigModalProps {
  open: boolean;
  skill: SkillItem;
  onClose: () => void;
  onSaved: () => void;
}

export const SkillConfigModal: React.FC<SkillConfigModalProps> = ({
  open,
  skill,
  onClose,
  onSaved,
}) => {
  const [apiKey, setApiKey] = useState('');
  const [envJson, setEnvJson] = useState('{}');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, configSetFetch] = useSkillConfigSet();

  useEffect(() => {
    if (open) {
      setApiKey('');
      setEnvJson('{}');
      setError(null);
    }
  }, [open]);

  const handleSave = useCallback(async () => {
    setSaving(true);
    setError(null);
    try {
      let env: Record<string, string> = {};
      if (envJson.trim()) {
        env = JSON.parse(envJson);
      }
      await configSetFetch({
        data: {
          skillId: skill.slug,
          config: {
            apiKey: apiKey || undefined,
            env: Object.keys(env).length > 0 ? env : undefined,
          },
        },
      });
      message.success('配置已保存');
      onSaved();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('JSON')) {
        setError('环境变量 JSON 格式错误');
      } else {
        setError(msg);
      }
    } finally {
      setSaving(false);
    }
  }, [skill.slug, apiKey, envJson, configSetFetch, onSaved, onClose]);

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      title={`配置 - ${skill.name}`}
      open={open}
      onCancel={onClose}
      footer={false}
      width={480}
    >
      <ContentWrapper>
        <ScrollableBody>
          {error && <Alert title={error} type="error" showIcon closable />}

          <div>
            <FormLabel>API Key</FormLabel>
            <Input.Password
              placeholder="输入 API Key（可选）"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
            <Hint>Skill 运行时使用的 API 密钥</Hint>
          </div>

          <div>
            <FormLabel>环境变量（JSON）</FormLabel>
            <Input.TextArea
              rows={6}
              value={envJson}
              onChange={(e) => setEnvJson(e.target.value)}
              placeholder='{"KEY": "value"}'
              style={{ fontFamily: 'Monaco, Menlo, monospace', fontSize: FontSize.Small }}
            />
            <Hint>额外注入的环境变量</Hint>
          </div>
        </ScrollableBody>

        <FooterActions>
          <Button onClick={onClose} disabled={saving}>取消</Button>
          <Button type="primary" onClick={handleSave} loading={saving}>
            保存配置
          </Button>
        </FooterActions>
      </ContentWrapper>
    </Modal>
  );
};
