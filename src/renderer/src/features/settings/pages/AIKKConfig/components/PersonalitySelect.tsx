import React, { useCallback, useMemo } from 'react';
import { Radio, Input, Card, Space } from 'antd';
import type { AIKKConfig, PersonalityOption } from '../types';

interface PersonalitySelectProps {
  config: AIKKConfig;
  options: PersonalityOption[];
  onChange: (updates: Partial<AIKKConfig>) => void;
}

/** 性格选择组件 */
const PersonalitySelect: React.FC<PersonalitySelectProps> = ({ config, options, onChange }) => {
  /** 当前选中的预设 */
  const selectedPreset = useMemo(() => {
    return config.personality.preset;
  }, [config.personality.preset]);

  /** 当前选中的选项详情 */
  const selectedOption = useMemo(() => {
    return options.find((opt) => opt.value === selectedPreset);
  }, [options, selectedPreset]);

  /** 处理预设变化 */
  const handlePresetChange = useCallback(
    (value: string) => {
      onChange({
        personality: {
          preset: value as AIKKConfig['personality']['preset'],
          customDescription: value === 'custom' ? config.personality.customDescription : undefined,
        },
      });
    },
    [onChange, config.personality.customDescription],
  );

  /** 处理自定义描述变化 */
  const handleCustomDescriptionChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      onChange({
        personality: {
          ...config.personality,
          customDescription: e.target.value,
        },
      });
    },
    [onChange, config.personality],
  );

  return (
    <div className="personality-select">
      <Radio.Group value={selectedPreset} onChange={(e) => handlePresetChange(e.target.value)}>
        <Space direction="vertical" style={{ width: '100%' }}>
          {options.map((option) => (
            <Card
              key={option.value}
              hoverable
              size="small"
              onClick={() => handlePresetChange(option.value)}
              style={{
                border: selectedPreset === option.value ? '2px solid #1890ff' : '1px solid #d9d9d9',
              }}
            >
              <Radio value={option.value}>
                <strong>{option.label}</strong>
                <div style={{ color: '#666', fontSize: '12px', marginTop: '4px' }}>{option.description}</div>
              </Radio>
            </Card>
          ))}
        </Space>
      </Radio.Group>

      {selectedPreset === 'custom' && (
        <div style={{ marginTop: '16px' }}>
          <Input.TextArea
            value={config.personality.customDescription || ''}
            onChange={handleCustomDescriptionChange}
            placeholder="请输入自定义性格描述，例如：温柔体贴，喜欢用可爱的语气说话..."
            rows={4}
            maxLength={500}
            showCount
          />
        </div>
      )}

      {selectedOption && selectedPreset !== 'custom' && (
        <div style={{ marginTop: '16px', padding: '12px', background: '#f5f5f5', borderRadius: '4px' }}>
          <div style={{ fontWeight: 'bold', marginBottom: '8px' }}>已选择: {selectedOption.label}</div>
          <div style={{ color: '#666' }}>{selectedOption.description}</div>
        </div>
      )}
    </div>
  );
};

export default PersonalitySelect;
