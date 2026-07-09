import styled from 'styled-components';

export const FooterWrapper = styled.div`
  height: 100px;
  display: flex;
  justify-content: center;
`;

export const MenuWrapper = styled.div`
  height: 100%;
  min-width: 380px;
  background: var(--menu-background);
  border-radius: 4px 4px 0 0;
  display: flex;
`;

export const GhostWrapper = styled.div`
  user-select: none;
  cursor: pointer;

  &:hover .menu-card {
    animation: layout-bounce 1s;
  }
`;

export const StyledMenuCard = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;

  width: 70px;
  height: 70px;
  background: hsla(0, 0%, 100%, 0.75);

  border-radius: 10px;
  outline: none;
  box-shadow: 0 2px 4px rgb(0 0 0 / 25%);
  transition: all 0.5s;
  margin: 10px 15px;
  color: var(--text-color);

  svg {
    position: relative;
    top: 4px;
  }

  &:hover {
    color: var(--text-hover-color);
  }
`;
