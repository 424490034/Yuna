import React, { useCallback, useMemo } from 'react';
import { InfoCircleOutlined } from '@ant-design/icons';
import { Divider, Flex, Select, Slider, Tooltip } from 'antd';
import { Form } from '../../../../../Form';

type SeedanceConfigFieldsProps = {
  disabled: boolean;
};

export const SeedanceConfigFields: React.FC<SeedanceConfigFieldsProps> = ({
  disabled,
}) => {
  const buildLabel = useCallback((text: string, tip?: string) => {
    if (!tip) return text;
    return (
      <Flex align="center" gap={4}>
        <span>{text}</span>
        <Tooltip title={tip}>
          <InfoCircleOutlined style={{ cursor: 'help', color: 'rgba(0,0,0,.45)' }} />
        </Tooltip>
      </Flex>
    );
  }, []);

  const sizeOptions = useMemo(
    () => [
      { label: '16:9', value: '16:9' },
      { label: '9:16', value: '9:16' },
      { label: '4:3', value: '4:3' },
      { label: '3:4', value: '3:4' },
      { label: '1:1', value: '1:1' },
      { label: '21:9', value: '21:9' },
      { label: 'keep_ratio', value: 'keep_ratio' },
      { label: 'adaptive', value: 'adaptive' },
    ],
    [],
  );

  return (
    <>
      <Divider style={{ margin: '8px 0 16px' }}>基础参数</Divider>
      <Form.Item
        label={buildLabel(
          '生成时长（seconds）',
          '视频时长,时长范围 >=4  <12',
        )}
        name="seconds"
        rules={[{ required: true, message: '请输入 seconds' }]}
      >
        <Slider disabled={disabled} min={4} max={11} step={1} />
      </Form.Item>
      <Form.Item
        label={buildLabel('视频尺寸比例（size）', '视频宽高比')}
        name="size"
        rules={[{ required: true, message: '请选择 size' }]}
      >
        <Select disabled={disabled} options={sizeOptions} />
      </Form.Item>
    </>
  );
};
