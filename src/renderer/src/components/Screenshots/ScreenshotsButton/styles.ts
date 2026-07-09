import styled from 'styled-components';
import { BUTTON_SIZE } from '../styles';

interface ButtonProps {
  checked?: boolean;
  disabled?: boolean;
}

export const ButtonContainer = styled.div<ButtonProps>`
  width: ${BUTTON_SIZE};
  height: ${BUTTON_SIZE};
  line-height: ${BUTTON_SIZE};
  color: #333;
  font-size: 22px;
  text-align: center;
  margin: 0 3px;
  vertical-align: middle;
  cursor: ${props => props.disabled ? 'not-allowed' : 'pointer'};
  
  ${props => (props.checked || !props.disabled) && `
    &:hover {
      background-color: #eee;
      outline: 1px solid #777;
    }
  `}
  
  ${props => props.checked && `
    background-color: #eee;
    outline: 1px solid #777;
  `}
  
  ${props => props.disabled && `
    color: #bbb;
    
    &:hover {
      background-color: #fff;
      outline: none;
    }
  `}
`;