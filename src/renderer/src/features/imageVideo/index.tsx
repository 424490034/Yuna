import React from 'react';
import { AllReducers } from '../../reducers';
import { useSelector } from 'react-redux';
import styled from 'styled-components';
import { ImageVideoTabConfigProvider } from './providers/useImageVideoTabConfig';
import { Content } from './layout/Content';
import { ImageAndVideoToolBar } from './layout/Tooltip';
import { ImageVideoColor } from './styles/imageVideoColor';

export const ImageAndVideoPage = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.imageAndVideo);

  const containerId = wnapp.icon + 'App';

  return (
    <Wrapper
      className="msfiles floatTab dpShad relative"
      data-size={wnapp.size}
      data-max={wnapp.max}
      style={{
        ...(wnapp.size == 'cstm' ? wnapp.dim : null),
        borderRadius: wnapp.size === 'full' ? 0 : 12,
        zIndex: wnapp.z,
      }}
      data-hide={wnapp.hide}
      id={containerId}
    >
      {!wnapp.hide && (
        <ImageVideoTabConfigProvider>
          <ImageAndVideoToolBar
            app={wnapp.action}
            icon={wnapp.icon}
            size={wnapp.size}
            name="图片和视频"
            invert
          />
          <Content action={wnapp.action as string} />
        </ImageVideoTabConfigProvider>
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  background: ${ImageVideoColor.GlobalBackground};
`;
