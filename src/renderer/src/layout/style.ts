import styled from 'styled-components';
import BoardBgcImage from '../assets/basics/bgc.jpg';
import { Color } from '../styles/Color';

export const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  font-family: 'Ubuntu', sans-serif;
  background: url(${BoardBgcImage}) no-repeat 0 0;
  background-position: 50%;
  background-size: cover;
`;

export const BodyWrapper = styled.div`
  height: calc(100% - 135px);
  margin: 5px;
  padding: 5px;
`;

export const GhostWrapper = styled.div<{ isShow: boolean }>`
  height: calc(100% - 25px);
  display: flex;
  background: var(
    ${({ isShow }) => (isShow ? Color.LayoutBackground : Color.Transparent)}
  );

  border: 2px solid
    var(${({ isShow }) => (isShow ? Color.LayoutBorder : Color.Transparent)});
  border-radius: 4px;

  padding: ${({ isShow }) => (isShow ? '12px' : '0')};
  padding-right: 0;
  transition: background 0.5s;
`;

export const ContentWrapper = styled.div<{ isShow: boolean }>`
  flex: 1;
  overflow: auto;
  margin-right: 12px;

  border-radius: 4px;

  transition: background 0.5s;
`;
