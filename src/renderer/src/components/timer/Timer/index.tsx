import React from 'react';
import Digit from './digit';
import styles from './index.module.scss';

type TimerProps = {
  hours: number;
  minutes: number;
  seconds: number;
  isShowTitle?: boolean;
};

export default function Timer({
  hours,
  minutes,
  seconds,
  isShowTitle,
}: TimerProps) {
  return (
    <div className={styles.timerContainer}>
      <Digit
        value={hours}
        isShowTitle={isShowTitle}
        title="小时"
        addSeparator
      />
      <span className="separtorContainer">
        <span className="separtor" />
        <span className="separtor" />
      </span>
      <Digit
        value={minutes}
        isShowTitle={isShowTitle}
        title="分钟"
        addSeparator
      />
      <span className="separtorContainer">
        <span className="separtor" />
        <span className="separtor" />
      </span>
      <Digit value={seconds} isShowTitle={isShowTitle} title="秒" />
    </div>
  );
}
