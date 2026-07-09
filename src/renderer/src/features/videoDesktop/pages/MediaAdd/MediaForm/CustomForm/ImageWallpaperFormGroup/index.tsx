import React from 'react';
import styled from 'styled-components';
import { VideoDesktopColor } from '../../../../../styles/videoDesktopColor';
import { Form } from '../../../../../../../components/Form';
import {
  VideoDesktopFields,
  VideoDesktopValueType,
} from '../../../../../consts/videoDesktopFields';
import { FormInstance } from 'antd';
import { VideoUploadField } from '../../VideoUploadField';
import { WallpaperRadio } from '../../../../../components/Form/radio';
import {
  AnimateTypeKeys,
  AnimateTypeOptions,
} from '../../../../../consts/animateType';
import { AnimateTypeFormGroup } from './AnimateTypeFormGroup';
import { VideoTagsField } from '../../VideoTagsField';
import { VideoRemark } from '../../VideoRemark';

type ImageWallpaperFormGroupProps = {
  form: FormInstance;
};

export const ImageWallpaperFormGroup = ({
  form,
}: ImageWallpaperFormGroupProps) => {
  return (
    <>
      <WallpaperImageItemWrapper>
        <div className="title nav-2">
          <span className="stress">3</span>
          <span>壁纸预览</span>
        </div>
        <Form.Item
          name={VideoDesktopFields.ImageData}
          rules={[
            {
              validator: (_, value: VideoDesktopValueType) => {
                if (value && !value?.[VideoDesktopFields.VideoPath]) {
                  return Promise.reject('请选择壁纸');
                }

                return Promise.resolve();
              },
            },
          ]}
        >
          <VideoUploadField
            form={form}
            isImage
            accept="jpg,png,gif,awebp,webp"
          />
        </Form.Item>
      </WallpaperImageItemWrapper>
      <WallpaperImageItemWrapper>
        <div className="title nav-3">
          <span className="stress">5</span>
          <span>壁纸描述</span>
        </div>
        <Form.Item name={VideoDesktopFields.Remark}>
          <VideoRemark />
        </Form.Item>
      </WallpaperImageItemWrapper>
      <WallpaperImageItemWrapper>
        <div className="title nav-4">
          <span className="stress">6</span>
          <span>选择标签</span>
        </div>
        <Form.Item
          name={VideoDesktopFields.Tags}
          rules={[
            {
              validator: (_, value: string[] = []) => {
                if (value && value.length === 0) {
                  return Promise.reject('请选择标签');
                }

                return Promise.resolve();
              },
            },
          ]}
        >
          <VideoTagsField />
        </Form.Item>
      </WallpaperImageItemWrapper>
      <WallpaperImageItemWrapper>
        <div className="title nav-1">
          <span className="stress">7</span>
          <span>壁纸动效</span>
        </div>
        <Form.Item
          name={VideoDesktopFields.AnimateType}
          initialValue={AnimateTypeKeys.Static}
        >
          <WallpaperRadio options={AnimateTypeOptions} />
        </Form.Item>
      </WallpaperImageItemWrapper>

      <AnimateTypeFormGroup form={form} />
    </>
  );
};

export const WallpaperImageItemWrapper = styled.div`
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
