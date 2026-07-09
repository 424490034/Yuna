import React from 'react';
import { QuicksModel } from '../../../reducers/sidepane';
import { SidePaneDispatchProps } from '../components/SidePane';
import { BasicsApp } from './BasicsApp';
import { WLANApp } from './WLANApp';
import { BluetoothApp } from './BluetoothApp';

export type QuicksAppProps = {
  qk: QuicksModel;
  onClickDispatch: (action: SidePaneDispatchProps) => void;
  pnstates: boolean[];
  idx: number;
};

export const QuicksApp = (props: QuicksAppProps) => {
  const { qk } = props;

  if (qk.src === 'wifi') {
    return <WLANApp {...props} />;
  }

  if (qk.src === 'bluetooth') {
    return <BluetoothApp {...props} />;
  }

  return <BasicsApp {...props} />;
};
