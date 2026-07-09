import React from 'react';
import { Form } from '../../../../../components/Form';
import styled from 'styled-components';
import { FormInstance } from 'antd';
import {
  VideoDesktopFields,
  VideoDesktopFormValues,
} from '../../../consts/videoDesktopFields';
import { PaperNameField } from './PaperNameField';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';
import { WallpaperRadio } from '../../../components/Form/radio';
import {
  WallpaperTypeKeys,
  WallpaperTypeOptions,
} from '../../../consts/wallpaperType';
import { CustomForm } from './CustomForm';

type MediaFormProps = {
  form: FormInstance;
  handleSubmit: (data: VideoDesktopFormValues) => void;
};

export const MediaForm = ({ form, handleSubmit }: MediaFormProps) => {
  return (
    <Form form={form} onFinish={handleSubmit} shouldShowFooter={false}>
      <Wrapper>
        <ItemWrapper>
          <div className="title nav-1">
            <span className="stress">1</span>
            <span>壁纸名称</span>
          </div>
          <Form.Item
            name={VideoDesktopFields.Name}
            rules={[
              {
                required: true,
                message: '请输入',
              },
            ]}
          >
            <PaperNameField />
          </Form.Item>
        </ItemWrapper>
        <ItemWrapper>
          <div className="title nav-4">
            <span className="stress">2</span>
            <span>壁纸类型</span>
          </div>
          <Form.Item
            name={VideoDesktopFields.WallpaperType}
            initialValue={WallpaperTypeKeys.Video}
          >
            <WallpaperRadio options={WallpaperTypeOptions} />
          </Form.Item>
        </ItemWrapper>

        <CustomForm form={form} />
      </Wrapper>
    </Form>
  );
};

const Wrapper = styled.div`
  margin-bottom: 50px;
  padding-left: 15px;
  padding-top: 10px;
`;

const ItemWrapper = styled.div`
  display: flex;
  .title {
    width: 120px;
    height: 100%;
    font-size: 14px;
    color: ${VideoDesktopColor.TitleColor};
    position: relative;
    top: -2px;
    border-right: 1px solid rgba(255, 255, 255, 0.1);
    margin-right: 60px;
  }

  .stress {
    font-size: 18px;
    font-weight: bold;
    margin-right: 5px;
  }

  .nav-1 {
    min-height: 70px;
  }

  .nav-2 {
    min-height: 255px;
  }

  .nav-3 {
    min-height: 103px;
  }

  .nav-4 {
    min-height: 100px;
  }
`;
