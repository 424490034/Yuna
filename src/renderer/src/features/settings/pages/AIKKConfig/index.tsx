import React, { useState, useCallback } from 'react';
import { Card, Steps, Button, message } from 'antd';
import NameInputs from './components/NameInputs';
import PersonalitySelect from './components/PersonalitySelect';
import { useAIKKConfig } from './hooks/useAIKKConfig';
import type { AIKKConfig } from './types';

/** aiKK 设置页面主组件 */
const AIKKConfigPage: React.FC = () => {
  const [currentStep, setCurrentStep] = useState(0);
  const [config, setConfig] = useState<AIKKConfig>({
    petName: '小助手',
    userName: '主人',
    personality: {
      preset: 'professional',
    },
  });

  const { personalityOptions, loading, saveConfig, validatePersonality } =
    useAIKKConfig();

  /** 更新配置 */
  const handleConfigChange = useCallback((updates: Partial<AIKKConfig>) => {
    setConfig((prev: AIKKConfig) => ({ ...prev, ...updates }));
  }, []);

  /** 保存配置 */
  const handleSave = useCallback(async () => {
    /** 验证配置 */
    if (!config.petName.trim()) {
      message.warning('请输入 AI 名称');
      return;
    }
    if (!config.userName.trim()) {
      message.warning('请输入用户称呼');
      return;
    }

    const validation = validatePersonality(config.personality);
    if (!validation.valid) {
      message.error(validation.error || '配置验证失败');
      return;
    }

    const result = await saveConfig(config);
    if (result.success) {
      message.success('配置已保存，人设文件已同步');
    } else {
      message.error(`保存失败: ${result.error}`);
    }
  }, [config, saveConfig, validatePersonality]);

  /** 下一步 */
  const handleNext = useCallback(() => {
    if (currentStep === 0) {
      if (!config.petName.trim()) {
        message.warning('请输入 AI 名称');
        return;
      }
      if (!config.userName.trim()) {
        message.warning('请输入用户称呼');
        return;
      }
    }
    if (currentStep === 1) {
      if (
        config.personality.preset === 'custom' &&
        !config.personality.customDescription?.trim()
      ) {
        message.warning('请填写自定义性格描述');
        return;
      }
    }
    setCurrentStep((prev) => Math.min(1, prev + 1));
  }, [currentStep, config]);

  /** 上一步 */
  const handlePrev = useCallback(() => {
    setCurrentStep((prev) => Math.max(0, prev - 1));
  }, []);

  return (
    <div className="aikk-config-page">
      <Card title="aiKK 人格配置">
        <Steps
          current={currentStep}
          onChange={setCurrentStep}
          items={[
            { title: '基本信息', description: '设置名称和称呼' },
            { title: '性格预设', description: '选择性格风格' },
          ]}
        />

        <div className="step-content" style={{ marginTop: 24, minHeight: 300 }}>
          {currentStep === 0 && (
            <NameInputs config={config} onChange={handleConfigChange} />
          )}

          {currentStep === 1 && (
            <PersonalitySelect
              config={config}
              options={personalityOptions}
              onChange={handleConfigChange}
            />
          )}
        </div>

        <div
          className="actions"
          style={{ marginTop: 24, display: 'flex', gap: 8 }}
        >
          <Button onClick={handlePrev} disabled={currentStep === 0}>
            上一步
          </Button>
          <Button type="primary" onClick={handleSave} loading={loading}>
            保存配置
          </Button>
          {currentStep < 1 && (
            <Button type="primary" onClick={handleNext}>
              下一步
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
};

export default AIKKConfigPage;
