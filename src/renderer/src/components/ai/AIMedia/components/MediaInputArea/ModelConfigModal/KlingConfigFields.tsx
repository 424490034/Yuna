import React, { useCallback, useMemo } from 'react';
import { InfoCircleOutlined } from '@ant-design/icons';
import { Divider, Flex, Input, Select, Slider, Tooltip } from 'antd';
import { Form } from '../../../../../Form';

type KlingConfigFieldsProps = {
  disabled: boolean;
};

export const KlingConfigFields: React.FC<KlingConfigFieldsProps> = ({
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

  const modeOptions = useMemo(
    () => [
      { label: 'std（高性能）', value: 'std' },
      { label: 'pro（高表现）', value: 'pro' },
    ],
    [],
  );

  const ratioOptions = useMemo(
    () => [
      { label: '16:9', value: '16:9' },
      { label: '9:16', value: '9:16' },
      { label: '1:1', value: '1:1' },
    ],
    [],
  );

  const durationOptions = useMemo(
    () => [
      { label: '5s', value: '5' },
      { label: '10s', value: '10' },
    ],
    [],
  );

  return (
    <>
      <Divider style={{ margin: '8px 0 16px' }}>基础参数</Divider>
      <Form.Item
        label={buildLabel(
          '负向提示词（negative_prompt）',
          '负向文本提示，可选，不能超过200个字符',
        )}
        name="negative_prompt"
        rules={[
          { required: true, message: '请输入 negative_prompt（可为空）' },
        ]}
      >
        <Input.TextArea
          disabled={disabled}
          autoSize={{ minRows: 2, maxRows: 6 }}
          placeholder="可为空"
        />
      </Form.Item>

      <Form.Item
        label={buildLabel(
          '自由度（cfg_scale）',
          '生成视频的自由度，值越大相关性越强，取值范围：[0,1]',
        )}
        name="cfg_scale"
        rules={[{ required: true, message: '请输入 cfg_scale' }]}
      >
        <Slider disabled={disabled} min={0} max={1} step={0.01} />
      </Form.Item>

      <Form.Item
        label={buildLabel(
          '模式（mode）',
          '生成视频的模式，可选，枚举值：std（高性能）或 pro（高表现）',
        )}
        name="mode"
        rules={[{ required: true, message: '请选择 mode' }]}
      >
        <Select disabled={disabled} options={modeOptions} />
      </Form.Item>

      <Form.Item
        label={buildLabel(
          '画面比例（aspect_ratio）',
          '生成视频的画面纵横比，可选，枚举值：16:9, 9:16, 1:1',
        )}
        name="aspect_ratio"
        rules={[{ required: true, message: '请选择 aspect_ratio' }]}
      >
        <Select disabled={disabled} options={ratioOptions} />
      </Form.Item>

      <Form.Item
        label={buildLabel(
          '时长（duration）',
          '生成视频时长，单位秒，可选，枚举值：5，10',
        )}
        name="duration"
        rules={[{ required: true, message: '请选择 duration' }]}
      >
        <Select disabled={disabled} options={durationOptions} />
      </Form.Item>

      <Form.Item
        label={buildLabel(
          '回调地址（callback_url）',
          '本次任务结果回调通知地址，可选',
        )}
        name="callback_url"
      >
        <Input disabled={disabled} placeholder="可为空" />
      </Form.Item>

      <Divider style={{ margin: '8px 0 16px' }}>运镜（camera_control）</Divider>
      <Form.Item
        label={buildLabel(
          '协议类型（type）',
          '控制摄像机运动的协议，可选，未指定则智能匹配',
        )}
        name={['camera_control', 'type']}
      >
        <Input disabled={disabled} placeholder="可为空，未指定则智能匹配" />
      </Form.Item>

      <Form.Item
        label={buildLabel(
          '水平运镜（horizontal）',
          '水平运镜，可选，取值范围：[-10, 10]',
        )}
        name={['camera_control', 'config', 'horizontal']}
      >
        <Slider disabled={disabled} min={-10} max={10} step={1} />
      </Form.Item>
      <Form.Item
        label={buildLabel(
          '垂直运镜（vertical）',
          '垂直运镜，可选，取值范围：[-10, 10]',
        )}
        name={['camera_control', 'config', 'vertical']}
      >
        <Slider disabled={disabled} min={-10} max={10} step={1} />
      </Form.Item>
      <Form.Item
        label={buildLabel(
          '水平摇镜（pan）',
          '水平摇镜，可选，取值范围：[-10, 10]',
        )}
        name={['camera_control', 'config', 'pan']}
      >
        <Slider disabled={disabled} min={-10} max={10} step={1} />
      </Form.Item>
      <Form.Item
        label={buildLabel(
          '垂直摇镜（tilt）',
          '垂直摇镜，可选，取值范围：[-10, 10]',
        )}
        name={['camera_control', 'config', 'tilt']}
      >
        <Slider disabled={disabled} min={-10} max={10} step={1} />
      </Form.Item>
      <Form.Item
        label={buildLabel(
          '旋转运镜（roll）',
          '旋转运镜，可选，取值范围：[-10, 10]',
        )}
        name={['camera_control', 'config', 'roll']}
      >
        <Slider disabled={disabled} min={-10} max={10} step={1} />
      </Form.Item>
      <Form.Item
        label={buildLabel('变焦（zoom）', '变焦，可选，取值范围：[-10, 10]')}
        name={['camera_control', 'config', 'zoom']}
      >
        <Slider disabled={disabled} min={-10} max={10} step={1} />
      </Form.Item>
    </>
  );
};
