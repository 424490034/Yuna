import React, { useCallback, useMemo } from 'react';
import { InfoCircleOutlined } from '@ant-design/icons';
import { Divider, Flex, InputNumber, Select, Slider, Tooltip } from 'antd';
import { Form } from '../../../../../Form';

type FluxConfigFieldsProps = {
  disabled: boolean;
};

export const FluxConfigFields: React.FC<FluxConfigFieldsProps> = ({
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

  const outputFormatOptions = useMemo(
    () => [
      { label: 'jpeg', value: 'jpeg' },
      { label: 'png', value: 'png' },
    ],
    [],
  );

  const booleanOptions = useMemo(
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
        label={buildLabel(
          '宽度（width）',
          '图片宽度,输出宽度以像素为单位。必须是 16 的倍数。如果省略，则与输入图像宽度相同。',
        )}
        name="width"
        rules={[{ required: true, message: '请输入宽度' }]}
      >
        <InputNumber
          disabled={disabled}
          min={64}
          step={16}
          style={{ width: '100%' }}
        />
      </Form.Item>
      <Form.Item
        label={buildLabel(
          '高度（height）',
          '图片高度,输出图像高度以像素为单位。必须是 16 的倍数。如果省略，则与输入图像高度相同。',
        )}
        name="height"
        rules={[{ required: true, message: '请输入高度' }]}
      >
        <InputNumber
          disabled={disabled}
          min={64}
          step={16}
          style={{ width: '100%' }}
        />
      </Form.Item>
      <Form.Item
        label={buildLabel(
          '迭代步数（steps）',
          '迭代步数，控制生成图像的质量与细节，数值越大生成越精细。示例：40。',
        )}
        name="steps"
        rules={[{ required: true, message: '请输入 steps' }]}
      >
        <Slider disabled={disabled} min={1} max={150} step={1} />
      </Form.Item>
      <Form.Item
        label="引导强度（guidance_scale）"
        name="guidance_scale"
        rules={[{ required: true, message: '请输入 guidance_scale' }]}
      >
        <Slider disabled={disabled} min={0} max={30} step={0.1} />
      </Form.Item>
      <Form.Item
        label={buildLabel(
          '随机种子（seed）',
          '随机种子，用于结果复现。相同参数和种子会生成相同图像。示例：42。',
        )}
        name="seed"
        rules={[{ required: true, message: '请输入 seed' }]}
      >
        <InputNumber
          disabled={disabled}
          min={0}
          step={1}
          style={{ width: '100%' }}
        />
      </Form.Item>

      <Divider style={{ margin: '8px 0 16px' }}>高级参数</Divider>
      <Form.Item
        label={buildLabel(
          '提示词放大（prompt_upsampling）',
          '是否启用提示词放大与优化，提升复杂描述解析能力。默认值：false。',
        )}
        name="prompt_upsampling"
        rules={[{ required: true, message: '请选择是否启用' }]}
      >
        <Select disabled={disabled} options={booleanOptions} />
      </Form.Item>
      <Form.Item
        label={buildLabel(
          '安全容忍度（safety_tolerance）',
          '安全容忍度，用于内容合规控制。数值越低，越严格。示例：2。',
        )}
        name="safety_tolerance"
        rules={[{ required: true, message: '请输入 safety_tolerance' }]}
      >
        <Slider disabled={disabled} min={0} max={10} step={1} />
      </Form.Item>
      <Form.Item
        label={buildLabel(
          '间隔（interval）',
          '输出或检查间隔，调控内部生成流程。示例：2。',
        )}
        name="interval"
        rules={[{ required: true, message: '请输入 interval' }]}
      >
        <Slider disabled={disabled} min={1} max={10} step={1} />
      </Form.Item>
      <Form.Item
        label={buildLabel(
          '输出格式（output_format）',
          '输出图像格式，支持如 "jpeg", "png" 等。示例："jpeg"。',
        )}
        name="output_format"
        rules={[{ required: true, message: '请选择输出格式' }]}
      >
        <Select disabled={disabled} options={outputFormatOptions} />
      </Form.Item>
    </>
  );
};
