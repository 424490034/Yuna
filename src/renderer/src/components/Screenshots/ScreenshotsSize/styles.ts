import styled from 'styled-components';
import { SIZECOLOR_SIZE } from '../styles';
import { Color } from '../../../styles/Color';

export const SizeContainer = styled.div`
  height: ${SIZECOLOR_SIZE};
  display: flex;
  align-items: center;
`;

interface SizeItemProps {
  active?: boolean;
}

export const SizeItem = styled.div<SizeItemProps>`
  width: ${SIZECOLOR_SIZE};
  height: ${SIZECOLOR_SIZE};
  position: relative;
  margin: 0 3px;
  cursor: pointer;
`;

export const SizePointer = styled.div<SizeItemProps>`
  background-color: ${props => props.active ? Color.ScreenshotsPoint : '#555'};
  border-radius: 50%;
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
`;