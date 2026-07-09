import React, { useEffect, useState, useRef } from 'react'
import styled from 'styled-components'
import { GridLayout } from './GridLayout'

export const BoardGridLayout = () => {
  const wrapperRef = useRef<HTMLDivElement>(null)

  const [width, setWidth] = useState<number>()

  useEffect(() => {
    if (wrapperRef?.current?.scrollWidth) {
      setWidth(wrapperRef?.current?.scrollWidth)
    }
  }, [])

  return (
    <Wrapper ref={wrapperRef}>{width !== undefined && <GridLayout />}</Wrapper>
  )
}

const Wrapper = styled.div`
  position: relative;
  flex: 1;
`
