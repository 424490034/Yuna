import React, { useMemo, useRef } from 'react'
import styled from 'styled-components'

const list = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]

type GridBackgroundProps = {
  height: number
}

export const GridBackground = ({ height }: GridBackgroundProps) => {
  const { current: xGrids } = useRef(list)

  const heightList = useMemo(() => {
    return new Array(height).fill(1).map((_, index) => index + 1)
  }, [height])

  return (
    <Wrapper>
      {heightList.map((item) => {
        return (
          <YWrapper key={item} data-testid={`y-grids-${item}`}>
            {xGrids.map((res) => {
              return (
                <StyleSquare key={res}>
                  <CustomBorder />
                </StyleSquare>
              )
            })}
          </YWrapper>
        )
      })}
    </Wrapper>
  )
}

const Wrapper = styled.div`
  position: relative;
  z-index: 2;
  background-color: #fafafa;
  overflow: hidden;
  width: 100%;
  height: 100%;
  border-right: 1px dashed rgba(170, 170, 170, 0.3);
  border-bottom: 1px dashed rgba(170, 170, 170, 0.3);
`

const YWrapper = styled.div`
  width: 100%;
  height: 120px;
  display: flex;
`

const StyleSquare = styled.div`
  flex: 1;
  position: relative;
`

const CustomBorder = styled.div`
  width: calc(100% + 8px);
  height: calc(100% + 8px);
  border: 1px dashed rgba(170, 170, 170, 0.3);
`
