import styled from 'styled-components';
import { SIZECOLOR_SIZE } from '../styles';

export const ColorContainer = styled.div`
  height: ${SIZECOLOR_SIZE};
  display: flex;
  align-items: center;
`;

interface ColorItemProps {
  active?: boolean;
}

export const ColorItem = styled.div<ColorItemProps>`
  border: 1px solid #777;
  width: ${SIZECOLOR_SIZE};
  height: ${SIZECOLOR_SIZE};
  cursor: pointer;
  position: relative;
  margin: 0 3px;
  
  &:before {
    content: "";
    display: ${props => props.active ? 'block' : 'none'};
    position: absolute;
    right: 0;
    bottom: 0;
    width: 10px;
    height: 10px;
    background-color: #333;
  }
  
  &:after {
    content: "";
    display: ${props => props.active ? 'block' : 'none'};
    width: 8px;
    height: 4px;
    position: absolute;
    right: 5px;
    bottom: 5px;
    border-bottom: 2px solid #fff;
    border-left: 2px solid #fff;
    transform: translate(5px, 2px) rotate(-45deg) scale(0.8, 0.8);
  }
`;