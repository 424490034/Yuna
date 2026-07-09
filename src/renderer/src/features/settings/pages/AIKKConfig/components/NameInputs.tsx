import React, { useCallback } from 'react';
import { Input, Form } from 'antd';
import type { AIKKConfig } from '../types';

interface NameInputsProps {
  config: AIKKConfig;
  onChange: (updates: Partial<AIKKConfig>) => void;
}

/** 名称输入组件 */
const NameInputs: React.FC<NameInputsProps> = ({ config, onChange }) => {
  /** 处理 AI 名称变化 */
  const handlePetNameChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onChange({ petName: e.target.value });
    },
    [onChange],
  );

  /** 处理用户称呼变化 */
  const handleUserNameChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onChange({ userName: e.target.value });
    },
    [onChange],
  );

  return (
    <div className="name-inputs">
      <Form.Item label="AI 名称" required>
        <Input
          value={config.petName}
          onChange={handlePetNameChange}
          placeholder="例如：小助手"
          maxLength={20}
        />
      </Form.Item>
      <Form.Item label="用户称呼" required>
        <Input
          value={config.userName}
          onChange={handleUserNameChange}
          placeholder="例如：主人"
          maxLength={20}
        />
      </Form.Item>
    </div>
  );
};

export default NameInputs;
