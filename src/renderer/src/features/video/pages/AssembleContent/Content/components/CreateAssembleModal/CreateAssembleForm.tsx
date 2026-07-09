import React, { useCallback, useEffect, useMemo } from 'react';
import { InputNumber, Row, Col } from 'antd';
import {
  Form,
  FileSelectInput,
  FolderSelectInput,
  Input,
  Select,
  Options,
} from '../../../../../../../components/Form';
import styled from 'styled-components';
import { Color } from '../../../../../../../styles/Color';
import { IconPack } from '../../../../../../../components/Icon';
import { DeleteFive, FileAdditionOne } from '@icon-park/react';
import { Empty } from '../../../../../../../components/Empty';
import { useSystemFolderPaths } from '../../../../../../../apis/computer/systemFolder';
import { SystemPathKeys } from '../../../../../../../../../main/utils/nodeServer/types/computer/systemPaths';
import type { CreateAssembleFormItem } from './index';

type Props = {
  open: boolean;
  loading?: boolean;
  initValues?: Partial<CreateAssembleFormItem>[];
  onCancel: () => void;
  handleOk: (
    values: (CreateAssembleFormItem & { exportPath: string })[],
  ) => void;
};

export const CreateAssembleForm: React.FC<Props> = ({
  open,
  loading,
  initValues,
  onCancel,
  handleOk,
}) => {
  const [{ data: systemPaths }] = useSystemFolderPaths();

  const [form] = Form.useForm<{
    exportPath: string;
    list: CreateAssembleFormItem[];
  }>();

  const initial = useMemo<{
    exportPath: string;
    list: CreateAssembleFormItem[];
  }>(
    () => ({
      exportPath: '',
      list: (initValues && initValues.length > 0
        ? (initValues as CreateAssembleFormItem[])
        : [
            {
              videoPath: '',
              audioPath: '',
              subtitlePath: undefined,
              rename: '',
              mode: 'audio',
              audioStart: 0,
              audioEnd: undefined,
              subtitleStyle: 'default',
              fontSizeMode: 'auto',
              customFontSize: undefined,
            },
          ]),
    }),
    [initValues],
  );

  const onFinish = useCallback(
    (values: { exportPath: string; list: CreateAssembleFormItem[] }) => {
      const exportPath = values.exportPath;
      const list = values.list || [];
      handleOk(list.map((v) => ({ ...v, exportPath })));
    },
    [handleOk],
  );

  useEffect(() => {
    if (open) {
      const downloads = (systemPaths || []).find(
        (p) => p.value === SystemPathKeys.Downloads,
      )?.path;
      const current = form.getFieldValue('exportPath');
      if (!current && downloads) {
        form.setFieldsValue({ exportPath: downloads });
      }
      if (initValues && initValues.length > 0) {
        form.setFieldsValue({ list: initValues });
      }
    } else {
      form.resetFields();
    }
  }, [open, initValues, systemPaths, form]);

  return (
    <Form
      form={form}
      layout={"vertical"}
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
        name={'exportPath'}
        label={'导出路径'}
        rules={[{ required: true, message: '请选择导出路径' }]}
      >
        <FolderSelectInput />
      </Form.Item>
      <Form.List name={'list'}>
        {(fields, { add, remove }) => (
          <div style={{ position: 'relative', minHeight: 30 }}>
            {fields.length === 0 && (
              <Empty
                title={'暂无合成项'}
                desc={'请点击右下角 + 按钮新增任务'}
                color={Color.WhiteTextColor}
              />
            )}
            {fields.map((field) => (
              <ItemWrapper key={field.key}>
                <Row gutter={[12, 12]}>
                  <Col span={12}>
                    <Form.Item
                      name={[field.name, 'videoPath']}
                      label={'视频文件'}
                      rules={[{ required: true, message: '请选择视频文件' }]}
                    >
                      <FileSelectInput
                        accept={'mp4,mkv,avi,flv,mov,wmv'}
                        onChange={(p) => {
                          if (p) {
                            const idx = Math.max(
                              p.lastIndexOf('/'),
                              p.lastIndexOf('\\'),
                            );
                            const base = idx >= 0 ? p.slice(idx + 1) : p;
                            const dot = base.lastIndexOf('.');
                            const rename = dot > 0 ? base.slice(0, dot) : base;
                            form.setFields([
                              {
                                name: ['list', field.name, 'rename'],
                                value: rename,
                              },
                            ]);
                          }
                        }}
                      />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item
                      name={[field.name, 'audioPath']}
                      label={'音频文件'}
                      rules={[{ required: true, message: '请选择音频文件' }]}
                    >
                      <FileSelectInput accept={'mp3,wav,aac,ogg,flac'} />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item
                      name={[field.name, 'subtitlePath']}
                      label={'字幕文件（可选）'}
                    >
                      <FileSelectInput accept={'srt,ass,lrc'} />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item
                      name={[field.name, 'rename']}
                      label={'重命名'}
                      rules={[{ required: true, message: '请填写重命名' }]}
                    >
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item
                      name={[field.name, 'mode']}
                      label={'时长模式'}
                      initialValue="audio"
                    >
                      <Select>
                        <Options value={'video'}>以视频时长为主</Options>
                        <Options value={'audio'}>以音频时长为主</Options>
                      </Select>
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item shouldUpdate noStyle>
                      {() =>
                        (form.getFieldValue(['list', field.name, 'mode']) ||
                          'video') === 'video' ? (
                          <Row gutter={[12, 12]}>
                            <Col span={12}>
                              <Form.Item
                                name={[field.name, 'audioStart']}
                                label={'音频开始时间（秒）'}
                              >
                                <InputNumber
                                  min={0}
                                  step={0.1}
                                  style={{ width: '100%' }}
                                />
                              </Form.Item>
                            </Col>
                            <Col span={12}>
                              <Form.Item
                                name={[field.name, 'audioEnd']}
                                label={'音频结束时间（秒）'}
                              >
                                <InputNumber
                                  min={0}
                                  step={0.1}
                                  style={{ width: '100%' }}
                                />
                              </Form.Item>
                            </Col>
                          </Row>
                        ) : null
                      }
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item
                      name={[field.name, 'subtitleStyle']}
                      label={'字幕样式'}
                      initialValue="default"
                    >
                      <Select>
                        <Options value={'default'}>默认</Options>
                        <Options value={'bold'}>加粗</Options>
                        <Options value={'shadow'}>阴影</Options>
                      </Select>
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item
                      name={[field.name, 'fontSizeMode']}
                      label={'字体大小模式'}
                      initialValue="auto"
                    >
                      <Select>
                        <Options value={'auto'}>自动</Options>
                        <Options value={'custom'}>自定义</Options>
                      </Select>
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item shouldUpdate noStyle>
                      {() =>
                        (form.getFieldValue([
                          'list',
                          field.name,
                          'fontSizeMode',
                        ]) || 'auto') === 'custom' ? (
                          <Form.Item
                            name={[field.name, 'customFontSize']}
                            label={'自定义字体大小（px）'}
                          >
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
                  </Col>
                  <RemoveIcon onClick={() => remove(field.name)}>
                    <IconPack Comp={DeleteFive} color={Color.Error} theme={'filled'} />
                  </RemoveIcon>
                </Row>
              </ItemWrapper>
            ))}
            <AddFloating
              onClick={() =>
                add({
                  videoPath: '',
                  audioPath: '',
                  subtitlePath: undefined,
                  rename: '',
                  mode: 'video',
                  audioStart: 0,
                  audioEnd: undefined,
                  subtitleStyle: 'default',
                  fontSizeMode: 'auto',
                  customFontSize: undefined,
                })
              }
            >
              <IconPack Comp={FileAdditionOne} />
            </AddFloating>
          </div>
        )}
      </Form.List>
    </Form>
  );
};

export default CreateAssembleForm;

const ItemWrapper = styled.div`
  border: 1px dashed ${Color.WhiteBorderColor};
  border-radius: 8px;
  padding: 12px;
  margin-bottom: 12px;
  position: relative;
`;

const RemoveIcon = styled.div`
  position: absolute;
  top: 8px;
  right: 8px;
  cursor: pointer;
`;

const AddFloating = styled.div`
  position: absolute;
  right: 48px;
  bottom: 0px;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: ${Color.Primary};
  display: flex;
  align-items: center;
  justify-content: center;
  color: ${Color.White};
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
  cursor: pointer;
  z-index: 1000;
`;

