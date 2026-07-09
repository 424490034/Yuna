import styled from 'styled-components';
import { BUTTON_SIZE } from '../styles';

export const OperationsContainer = styled.div`
  position: absolute;
  left: 0;
  top: 0;
  will-change: transform;
`;

export const OperationsButtons = styled.div`
  display: flex;
  align-items: center;
  padding: 3px;
  border-radius: 2px;
  border: 1px solid #ddd;
  background-color: #fff;
  overflow: hidden;
`;

export const OperationsDivider = styled.div`
  background-color: #ddd;
  width: 1px;
  height: ${BUTTON_SIZE};
  margin: 0 3px;
`;