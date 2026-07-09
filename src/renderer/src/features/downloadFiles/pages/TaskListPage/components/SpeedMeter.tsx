import React from 'react';
import styled from 'styled-components';

const MeterContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 10px 20px;
  background-color: #f9f9f9;
  border-top: 1px solid #eee;
`;

const SpeedLabel = styled.div`
  font-size: 12px;
  color: #888;
  margin-right: 5px;
`;

const SpeedValue = styled.div`
  font-size: 14px;
  font-weight: 500;
  color: #333;
`;

interface SpeedMeterProps {
  speed: string;
}

export const SpeedMeter: React.FC<SpeedMeterProps> = ({ speed }) => {
  return (
    <MeterContainer>
      <SpeedLabel>最大</SpeedLabel>
      <SpeedValue>{speed}</SpeedValue>
    </MeterContainer>
  );
};
