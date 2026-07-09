import React from 'react';
import styled from 'styled-components';
import { VideoDesktopColor } from '../../../../styles/videoDesktopColor';
import { Form } from '../../../../../../components/Form';
import {
  VideoDesktopFields,
  VideoDesktopValueType,
} from '../../../../consts/videoDesktopFields';
import { VideoUploadField } from '../VideoUploadField';
import { VideoRemark } from '../VideoRemark';
import { VideoTagsField } from '../VideoTagsField';
import { FormInstance } from 'antd';

type VideoWallpaperFormGroupProps = {
  form: FormInstance;
};

export const VideoWallpaperFormGroup = ({
  form,
}: VideoWallpaperFormGroupProps) => {
  return (
    <>
      <ItemWrapper>
        <div className="title nav-2">
          <span className="stress">3</span>
          <span>壁纸预览</span>
        </div>
        <Form.Item
          name={VideoDesktopFields.VideoData}
          rules={[
            {
              validator: (_, value: VideoDesktopValueType) => {
                if (value && !value?.[VideoDesktopFields.VideoPath]) {
                  return Promise.reject('请选择视频');
                }

                return Promise.resolve();
              },
            },
          ]}
        >
          <VideoUploadField form={form} accept="flv,mp4,m3u8,mkv,avi" />
        </Form.Item>
      </ItemWrapper>
      <ItemWrapper>
        <div className="title nav-3">
          <span className="stress">4</span>
          <span>壁纸描述</span>
        </div>
        <Form.Item name={VideoDesktopFields.Remark}>
          <VideoRemark />
        </Form.Item>
      </ItemWrapper>

      <ItemWrapper>
        <div className="title nav-4">
          <span className="stress">5</span>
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
      </ItemWrapper>
    </>
  );
};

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
