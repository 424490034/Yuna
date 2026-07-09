import React from 'react';
import styled from 'styled-components';
import {
  MusicWallpaperTypeKeys,
  MusicWallpaperTypeOptions,
} from '../../../../../../consts/musicWallpaperType';
import { Radio, RadioChangeEvent } from 'antd';
import { VideoDesktopColor } from '../../../../../../styles/videoDesktopColor';
import { Form } from '../../../../../../../../components/Form';
import { VideoDesktopFields } from '../../../../../../consts/videoDesktopFields';
import { MusicSelectField } from '../../../MusicSelectField';

type MusicItemProps = {
  value?: MusicWallpaperTypeKeys;
  onChange?: (value: MusicWallpaperTypeKeys) => void;
};

export const MusicItem = ({ value, onChange }: MusicItemProps) => {
  return (
    <Wrapper>
      <RadioWrapper>
        <Radio.Group
          options={MusicWallpaperTypeOptions}
          onChange={({ target: { value: newValue } }: RadioChangeEvent) =>
            onChange?.(newValue)
          }
          value={value}
        />
      </RadioWrapper>
      {(value === MusicWallpaperTypeKeys.AssignMusic ||
        value === MusicWallpaperTypeKeys.OnlyMusic) && (
        <Form.Item name={VideoDesktopFields.ImageAudioPath}>
          <MusicSelectField />
        </Form.Item>
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  padding-top: 5px;
`;

const RadioWrapper = styled.div`
  height: 32px;
  .ant-radio-wrapper {
    color: ${VideoDesktopColor.TitleColor};
  }
`;
