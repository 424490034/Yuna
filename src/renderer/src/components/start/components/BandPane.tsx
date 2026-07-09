import React, { useMemo } from 'react';
import type { CSSProperties } from 'react';
import { useSelector } from 'react-redux';
import { Icon } from '../../General';
import { AllReducers } from '../../../reducers';

interface PrefixStyle extends CSSProperties {
  '--prefix': string;
}

export const BandPane: React.FC = () => {
  const sidepane = useSelector((state: AllReducers) => state.sidepane);
  const styleVar = useMemo<PrefixStyle>(() => ({ '--prefix': 'BAND' }), []);

  return (
    <div
      className="bandpane dpShad"
      data-hide={sidepane.banhide}
      style={styleVar}
    >
      <div className="bandContainer">
        <Icon className="hvlight" src="defender" width={17} />
        <Icon className="hvlight" src="spotify" width={17} />
        <Icon className="hvlight" src="teams" width={17} />
      </div>
    </div>
  );
};

export default BandPane;
