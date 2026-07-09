import React, { useCallback, useMemo } from 'react';
import { InfoCircleOutlined } from '@ant-design/icons';
import { Divider, Flex, Select, Tooltip } from 'antd';
import { Form } from '../../../../../Form';

type SoraConfigFieldsProps = {
  disabled: boolean;
};

export const SoraConfigFields: React.FC<SoraConfigFieldsProps> = ({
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

  const secondsOptions = useMemo(
    () => [
      { label: '4s', value: '4' },
      { label: '8s', value: '8' },
      { label: '10s', value: '10' },
      { label: '12s', value: '12' },
      { label: '15s', value: '15' },
      { label: '25s', value: '25' },
    ],
    [],
  );

  const sizeOptions = useMemo(
    () => [
      { label: '1280x720', value: '1280x720' },
      { label: '720x1280', value: '720x1280' },
      { label: '1024x1792', value: '1024x1792' },
      { label: '1792x1024', value: '1792x1024' },
    ],
    [],
  );

  return (
    <>
      <Divider style={{ margin: '8px 0 16px' }}>基础参数</Divider>
      <Form.Item
        label={buildLabel(
          '生成时长（seconds）',
          '视频时长：default 分组支持 10、15、25；openai 原生/原价分组支持 4、8、12',
        )}
        name="seconds"
        rules={[{ required: true, message: '请选择 seconds' }]}
      >
        <Select disabled={disabled} options={secondsOptions} />
      </Form.Item>
      <Form.Item
        label={buildLabel(
          '视频尺寸（size）',
          '宽x高，会忽略具体数据 宽>高 为横屏，宽<高为竖屏',
        )}
        name="size"
        rules={[{ required: true, message: '请选择 size' }]}
      >
        <Select disabled={disabled} options={sizeOptions} />
      </Form.Item>
    </>
  );
};
