import { FormInstance, Input } from 'antd';
import React from 'react';
import { VideoDesktopFields } from '../../../../../../consts/videoDesktopFields';

import { Form } from '../../../../../../../../components/Form';
import { AnimateTypeKeys } from '../../../../../../consts/animateType';
import { WallpaperImageItemWrapper } from '..';
import { MusicItem } from './MusicItem';
import { MusicWallpaperTypeKeys } from '../../../../../../consts/musicWallpaperType';

type AnimateTypeFormGroupProps = {
  form: FormInstance;
};

export const AnimateTypeFormGroup = ({ form }: AnimateTypeFormGroupProps) => {
  const animateType = Form.useWatch(VideoDesktopFields.AnimateType, form);

  if (animateType === AnimateTypeKeys.Animate) {
    // todo 动效相关默认静态壁纸 动效后续开发
    return (
      <>
        <Form.Item
          name={VideoDesktopFields.ImageAnimateType}
          initialValue={AnimateTypeKeys.Static}
          hidden
        >
          <Input />
        </Form.Item>
      </>
    );
  }

  if (animateType === AnimateTypeKeys.Music) {
    return (
      <WallpaperImageItemWrapper>
        <div className="title nav-4">
          <span className="stress">8</span>
          <span>音乐壁纸类型</span>
        </div>
        <Form.Item
          name={VideoDesktopFields.ImageAudioType}
          initialValue={MusicWallpaperTypeKeys.Desktop}
        >
          <MusicItem />
        </Form.Item>
      </WallpaperImageItemWrapper>
    );
  }
  // todo 动效相关默认静态壁纸 动效后续开发
  return (
    <>
      <Form.Item
        name={VideoDesktopFields.ImageAnimateType}
        initialValue={AnimateTypeKeys.Static}
        hidden
      >
        <Input />
      </Form.Item>
    </>
  );
};
