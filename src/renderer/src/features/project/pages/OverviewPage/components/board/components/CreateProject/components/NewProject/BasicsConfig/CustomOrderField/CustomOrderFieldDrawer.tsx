import React from 'react';
import { Drawer } from '../../../../../../../../../../../../components/Drawer';
import {
  Form,
  Input,
} from '../../../../../../../../../../../../components/Form';
import { Button, Space } from 'antd';
import {
  CheckCircleOutlined,
  InfoCircleOutlined,
  MinusCircleOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { NewProjectBasicsConfigFormName } from '../../consts/form';
import styled from 'styled-components';
import { Color } from '../../../../../../../../../../../../styles/Color';

type CustomOrderFieldDrawerProps = {
  open: boolean;
  onClose: () => void;
  onClear: () => void;
};

export const CustomOrderFieldDrawer = ({
  open,
  onClose,
  onClear,
}: CustomOrderFieldDrawerProps) => {
  return (
    <Drawer title="自定义快捷指令" open={open} onClose={onClose} size={450}>
      <Form.List
        name={NewProjectBasicsConfigFormName.CustomOrders}
        initialValue={[]}
      >
        {(fields, { add, remove }) => (
          <>
            {fields.map(({ key, name, ...restField }) => (
              <Space
                key={key}
                style={{ display: 'flex', marginBottom: 8 }}
                align="baseline"
              >
                <Form.Item
                  {...restField}
                  name={[name, 'name']}
                  rules={[{ required: true, message: '请填写指令简称' }]}
                >
                  <Input placeholder="项目启动" />
                </Form.Item>
                <Form.Item
                  {...restField}
                  name={[name, 'value']}
                  rules={[{ required: true, message: '请填写执行内容' }]}
                >
                  <Input placeholder="例: npm run start" />
                </Form.Item>
                <MinusCircleOutlined
                  onClick={() => remove(name)}
                  style={{
                    color: Color.Error,
                  }}
                />
              </Space>
            ))}
            <DescWrapper>
              <InfoCircleOutlined />
              <span className="desc">填写数据即自动保存,无需手动提交</span>
            </DescWrapper>
            <Form.Item>
              <ActionWrapper>
                <ButtonWrapper
                  type="primary"
                  onClick={() => add()}
                  icon={<PlusOutlined />}
                  block
                >
                  新增
                </ButtonWrapper>
                <ButtonWrapper
                  type="primary"
                  onClick={onClear}
                  icon={<CheckCircleOutlined />}
                  block
                  danger
                  style={{
                    marginLeft: 8,
                  }}
                >
                  清空并退出
                </ButtonWrapper>
              </ActionWrapper>
            </Form.Item>
          </>
        )}
      </Form.List>
    </Drawer>
  );
};

const ButtonWrapper = styled(Button)`
  flex: 1;
`;

const ActionWrapper = styled.div`
  display: flex;
`;

const DescWrapper = styled.div`
  color: ${Color.DisableColor};
  font-size: 12px;

  .desc {
    margin-left: 8px;
  }

  margin-bottom: 24px;
`;
