import React, { useCallback, useMemo } from 'react';
import { InfoCircleOutlined } from '@ant-design/icons';
import { Divider, Flex, Select, Tooltip } from 'antd';
import { Form } from '../../../../../Form';

type VeoConfigFieldsProps = {
  disabled: boolean;
};

export const VeoConfigFields: React.FC<VeoConfigFieldsProps> = ({
  disabled,
}) => {
  const buildLabel = useCallback((text: string, tip?: string) => {
    if (!tip) return text;
    return (
      <Flex align="center" gap={4}>
        <span>{text}</span>
        <Tooltip title={tip}>
          <InfoCircleOutlined
            style={{ cursor: 'help', color: 'rgba(0,0,0,.45)' }}
          />
        </Tooltip>
      </Flex>
    );
  }, []);

  const secondsOptions = useMemo(() => [{ label: '8s', value: '8' }], []);

  const sizeOptions = useMemo(
    () => [
      { label: '1280x720', value: '1280x720' },
      { label: '720x1280', value: '720x1280' },
    ],
    [],
  );

  const watermarkOptions = useMemo(
    () => [
      { label: '关闭', value: false },
      { label: '开启', value: true },
    ],
    [],
  );

  return (
    <>
      <Divider style={{ margin: '8px 0 16px' }}>基础参数</Divider>
      <Form.Item
        label={buildLabel('生成时长（seconds）', '视频时长')}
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
      <Form.Item
        label={buildLabel('水印（watermark）', '是否需要水印 ，不传默认无水印')}
        name="watermark"
        rules={[{ required: true, message: '请选择 watermark' }]}
      >
        <Select disabled={disabled} options={watermarkOptions} />
      </Form.Item>
    </>
  );
};
