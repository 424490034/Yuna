import React, { useCallback } from 'react';
import { InputNumber } from 'antd';
import {
  Form,
  FileSelectInput,
  Input,
  Select,
  Options,
} from '../../../../../../../components/Form';
import { ComposeTask } from '../../../../../../../../../main/utils/nodeServer/types/video/compose';

type Props = {
  loading?: boolean;
  initial: Partial<ComposeTask>;
  handleOk: (values: Partial<ComposeTask>) => void;
  onCancel: () => void;
};

export const EditAssembleForm: React.FC<Props> = ({
  loading,
  initial,
  handleOk,
  onCancel,
}) => {
  const [form] = Form.useForm<Partial<ComposeTask>>();

  const onFinish = useCallback(
    (values: Partial<ComposeTask>) => {
      handleOk(values);
    },
    [handleOk],
  );

  return (
    <Form
      form={form}
      layout={'vertical'}
      initialValues={initial}
      onFinish={onFinish}
      shouldShowFooter
      submitProps={{ loading }}
      cancelProps={{ onClick: onCancel }}
      style={{
        width: '100%',
        maxHeight: 500,
        overflow: 'auto',
      }}
    >
      <Form.Item
        name={'videoPath'}
        label={'视频文件'}
        rules={[{ required: true, message: '请选择视频文件' }]}
      >
        <FileSelectInput accept={'mp4,mkv,avi,flv,mov,wmv'} />
      </Form.Item>
      <Form.Item
        name={'audioPath'}
        label={'音频文件'}
        rules={[{ required: true, message: '请选择音频文件' }]}
      >
        <FileSelectInput accept={'mp3,wav,aac,ogg,flac'} />
      </Form.Item>
      <Form.Item name={'subtitlePath'} label={'字幕文件（可选）'}>
        <FileSelectInput accept={'srt,ass,lrc'} />
      </Form.Item>
      <Form.Item
        name={'rename'}
        label={'重命名'}
        rules={[{ required: true, message: '请填写重命名' }]}
      >
        <Input />
      </Form.Item>
      <Form.Item name={'mode'} label={'时长模式'}>
        <Select>
          <Options value={'video'}>以视频时长为主</Options>
          <Options value={'audio'}>以音频时长为主</Options>
        </Select>
      </Form.Item>
      <Form.Item shouldUpdate noStyle>
        {() =>
          (form.getFieldValue('mode') || 'video') === 'video' ? (
            <>
              <Form.Item name={'audioStart'} label={'音频开始时间（秒）'}>
                <InputNumber min={0} step={0.1} style={{ width: '100%' }} />
              </Form.Item>
              <Form.Item name={'audioEnd'} label={'音频结束时间（秒）'}>
                <InputNumber min={0} step={0.1} style={{ width: '100%' }} />
              </Form.Item>
            </>
          ) : null
        }
      </Form.Item>
      <Form.Item name={'subtitleStyle'} label={'字幕样式'}>
        <Select>
          <Options value={'default'}>默认</Options>
          <Options value={'bold'}>加粗</Options>
          <Options value={'shadow'}>阴影</Options>
        </Select>
      </Form.Item>
      <Form.Item name={'fontSizeMode'} label={'字体大小模式'}>
        <Select>
          <Options value={'auto'}>自动</Options>
          <Options value={'custom'}>自定义</Options>
        </Select>
      </Form.Item>
      <Form.Item shouldUpdate noStyle>
        {() =>
          (form.getFieldValue('fontSizeMode') || 'auto') === 'custom' ? (
            <Form.Item name={'customFontSize'} label={'自定义字体大小（px）'}>
              <InputNumber
                min={16}
                max={80}
                step={2}
                style={{ width: '100%' }}
              />
            </Form.Item>
          ) : null
        }
      </Form.Item>
    </Form>
  );
};

export default EditAssembleForm;
