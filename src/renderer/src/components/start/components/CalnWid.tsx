import React, { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { useSelector } from 'react-redux';
import DyCalendar from '../../DyCalendar';
import { BasicsCSSTransition } from '../../basicsCSSTransition';
import { Icon } from '../../General';
import { AllReducers } from '../../../reducers';

interface PrefixStyle extends CSSProperties {
  '--prefix': string;
}

export const CalnWid: React.FC = () => {
  const sidepane = useSelector((state: AllReducers) => state.sidepane);
  const [collapse, setCollapse] = useState<string>('collapse');
  const styleVar = useMemo<PrefixStyle>(() => ({ '--prefix': 'CALN' }), []);

  const collapseToggler = () => {
    setCollapse((prev) => (prev === '' ? 'collapse' : ''));
  };

  return (
    <div
      className="calnpane dpShad"
      data-hide={sidepane.calhide}
      style={styleVar}
    >
      <div className="topBar pl-4 text-sm">
        <div className="date">
          {new Date().toLocaleDateString(undefined, {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
          })}
        </div>
        <div className={`collapser p-2 m-4 rounded`} onClick={collapseToggler}>
          {collapse === '' ? (
            <Icon fafa="faChevronDown" />
          ) : (
            <Icon fafa="faChevronUp" />
          )}
        </div>
      </div>

      <BasicsCSSTransition timeout={300} show={!!collapse}>
        <DyCalendar />
      </BasicsCSSTransition>
    </div>
  );
};

export default CalnWid;
