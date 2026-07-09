import React, { useEffect } from 'react';
import { useSelector } from 'react-redux';
import { Icon, ToolBar } from '../../../General';
import { AllReducers } from '../../../../reducers';

export const Camera = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.camera);
  const hide = useSelector((state: AllReducers) => state.apps.camera.hide);
  const streamRef = React.useRef<MediaStream | null>(null);

  const capture = () => {
    const video = document.querySelector('video') as HTMLVideoElement;
    const canvas = document.querySelector('canvas') as HTMLCanvasElement;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const df = video.videoWidth - video.videoHeight;

    (canvas.getContext('2d') as CanvasRenderingContext2D).drawImage(
      video,
      -df / 2,
      0,
      video.videoWidth + df,
      video.videoHeight,
    );
  };

  useEffect(() => {
    if (!hide) {
      const video = document.getElementById('camvideo') as HTMLVideoElement;

      video.setAttribute('playsinline', '');
      video.setAttribute('autoplay', '');
      video.setAttribute('muted', '');

      const constraints: MediaStreamConstraints = {
        audio: false,
        video: true,
      };

      navigator.mediaDevices.getUserMedia(constraints).then((dstream) => {
        streamRef.current = dstream;
        video.srcObject = dstream;
      });
    } else {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [hide]);

  return (
    <div
      className="wnCam floatTab dpShad"
      data-size={wnapp.size}
      id={wnapp.icon + 'App'}
      data-max={wnapp.max}
      style={{
        ...(wnapp.size == 'cstm' ? wnapp.dim : null),
        zIndex: wnapp.z,
      }}
      data-hide={wnapp.hide}
    >
      <ToolBar
        app={wnapp.action}
        icon={wnapp.icon}
        size={wnapp.size}
        name="相机"
        invert
        bg="#060606"
      />
      <div className="windowScreen flex flex-col" data-dock="true">
        <div className="restWindow flex-grow flex flex-col">
          <div className="camcont">
            <div className="camctrl">
              <div className="cmicon" title="相机" onClick={capture}>
                <Icon icon="camera" />
              </div>
              <canvas id="camcanvas"></canvas>
            </div>
            <div className="vidcont">
              <div className="vidwrap">
                <video id="camvideo"></video>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
