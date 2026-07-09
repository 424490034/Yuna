import React, { useCallback } from 'react';
import { FormatEmpty } from '../../FormatBodyList/FormContent/FormatEmpty';
import styled from 'styled-components';
import { Col, FormInstance, FormListFieldData, Row, Tooltip } from 'antd';
import { Color } from '../../../../../../../../styles/Color';
import { MinusCircleOutlined, PlusCircleOutlined } from '@ant-design/icons';
import { FormListHeader } from './FormListHeader';
import { FileName } from './FileName';
import { Form, Input } from '../../../../../../../../components/Form';
import { CreateFormatFormName } from '../consts/form';
import { FormatTypeSelect } from './FormatTypeSelect';
import { FileSelect } from '../../../../../../../../components/FileSelect';
import { FormatFormList as FormatFormListType } from '../consts/form';
import { useMessage } from '../../../../../../../../hooks/useMessage';
import { UploadVideoAccept } from '../../../../../../../../consts/video';

type FormatListProps = {
  fields: FormListFieldData[];
  add: () => void;
  remove: (del: number) => void;
  form: FormInstance;
};

export const FormatList = ({ form, fields, remove }: FormatListProps) => {
  const { info } = useMessage();

  const handleFileChange = useCallback(
    (filePath: string) => {
      const list = form.getFieldValue(
        CreateFormatFormName.VideoList,
      ) as FormatFormListType[];

      const fileName = filePath.slice(filePath.lastIndexOf('\\') + 1);

      const strIndex = fileName.lastIndexOf('.');

      const isRepet = list.findIndex(
        (res) => res[CreateFormatFormName.FilePath] === filePath,
      );

      if (isRepet !== -1) {
        info('该视频已存在...');
        return;
      }

      form.setFieldValue(CreateFormatFormName.VideoList, [
        ...list,
        {
          [CreateFormatFormName.Name]: fileName,
          [CreateFormatFormName.FilePath]: filePath,
          [CreateFormatFormName.Rename]: fileName.slice(0, strIndex),
        },
      ]);
    },
    [form, info],
  );

  return (
    <>
      <FormListHeader />
      {fields.length > 0 ? (
        fields.map(({ key, name, ...restField }, index) => (
          <StyledRow gutter={16} key={key}>
            <StyledCol
              span={8}
              style={{
                flexDirection: 'column',
              }}
            >
              <FileName listName={name} restField={restField} />
            </StyledCol>
            <StyledCol span={6}>
              <Form.Item
                {...restField}
                name={[name, CreateFormatFormName.FormatType]}
                rules={[{ required: true, message: '转码格式' }]}
                style={{
                  width: '100%',
                  marginBottom: 0,
                }}
              >
                <FormatTypeSelect form={form} name={name} />
              </Form.Item>
            </StyledCol>
            <StyledCol span={6}>
              <Form.Item
                {...restField}
                name={[name, CreateFormatFormName.Rename]}
                noStyle
              >
                <Input
                  placeholder="重命名"
                  style={{
                    width: '100%',
                  }}
                />
              </Form.Item>
            </StyledCol>
            <StyledCol span={3}>
              {fields.length - 1 === index && (
                <FileSelect
                  accept={UploadVideoAccept}
                  onChange={handleFileChange}
                >
                  <Tooltip title="拖动视频文件即可完成添加">
                    <PlusCircleOutlined
                      style={{
                        color: Color.Primary,
                        marginRight: 8,
                      }}
                    />
                  </Tooltip>
                </FileSelect>
              )}
              {!(fields.length <= 1) && (
                <MinusCircleOutlined
                  onClick={() => remove(name)}
                  style={{
                    color: Color.Error,
                  }}
                />
              )}
            </StyledCol>
          </StyledRow>
        ))
      ) : (
        <FileSelect
          accept="flv,mp4,mkv,avi,wmv,mp3,m4s"
          onChange={handleFileChange}
          style={{
            width: '100%',
          }}
        >
          <EmptyWrapper>
            <FormatEmpty />
          </EmptyWrapper>
        </FileSelect>
      )}
    </>
  );
};

const EmptyWrapper = styled.div`
  width: 100%;
  height: 200px;
  display: flex;
  align-items: center;
`;

const StyledRow = styled(Row)`
  min-height: 50px;
  margin: 8px 0;
  border-bottom: 1px dashed ${Color.WhiteBorderColor};
`;

const StyledCol = styled(Col)`
  padding: 0 8px;
  font-size: 16px;
  font-weight: bold;
  color: ${Color.WhiteTextColor};

  display: flex;
  align-items: center;
  justify-content: center;
`;
