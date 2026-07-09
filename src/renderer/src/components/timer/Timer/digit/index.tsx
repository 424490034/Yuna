import React, { useMemo } from 'react';
import styles from './index.module.scss';

type DigitProps = {
  value: number;
  title: string;
  isShowTitle?: boolean;
  addSeparator?: boolean;
};

export default function Digit({ value, title, isShowTitle }: DigitProps) {
  const [leftDigit, rightDigit] = useMemo(() => {
    const valueText = String(value).padStart(2, '0');
    return [valueText[0], valueText[1]];
  }, [value]);

  return (
    <div className={styles.container}>
      {isShowTitle ? <div className="title">{title}</div> : null}
      <div className="digitContainer">
        <div className="singleDigit">{leftDigit}</div>
        <div className="singleDigit">{rightDigit}</div>
      </div>
    </div>
  );
}
