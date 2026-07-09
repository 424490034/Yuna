import React from 'react';
import { useSelector } from 'react-redux';
import { ToolBar } from '../../General';
import { AllReducers } from '../../../reducers';

interface IFrameProps {
  icon: string;
  data: {
    invert?: boolean;
    url?: string;
  };
}

export const IFrame = (props: IFrameProps) => {
  const wnapp = useSelector((state: AllReducers) => state.apps[props.icon]);
  if (!wnapp) return null;
  /** 应用附加数据，优先使用 Redux 状态中的 data，否则使用 props 传入的 data */
  const data = wnapp.data ?? props.data;

  return wnapp.hide ? null : (
    <div
      data-size={wnapp.size}
      className={
        'floatTab dpShad ' +
        (data.invert != true ? 'lightWindow' : 'darkWindow')
      }
      data-max={wnapp.max}
      style={{
        ...(wnapp.size == 'cstm' ? wnapp.dim : null),
        zIndex: wnapp.z,
      }}
      data-hide={wnapp.hide}
      id={wnapp.icon + 'App'}
    >
      <ToolBar
        app={wnapp.action}
        icon={wnapp.icon}
        size={wnapp.size}
        name={wnapp.name}
        invert={data.invert == true ? true : null}
        noinvert
      />
      <div className="windowScreen flex flex-col" data-dock="true">
        <div className="restWindow flex-grow flex flex-col">
          <div className="flex-grow overflow-hidden">
            <webview
              src={data.url}
              // allow="camera;microphone"
              className="w-full h-full"
              // frameborder="0"
            ></webview>
          </div>
        </div>
      </div>
    </div>
  );
};
