import React, { ReactElement, useCallback } from 'react'
import ScreenshotsButton from '../../ScreenshotsButton'
import useHistory from '../../hooks/useHistory'
import useLang from '../../hooks/useLang'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function Undo (): ReactElement<any> {
  const lang = useLang()
  const [history, historyDispatcher] = useHistory()

  const onClick = useCallback(() => {
    historyDispatcher.undo()
  }, [historyDispatcher])

  return (
    <ScreenshotsButton
      title={lang.operation_undo_title}
      icon='icon-undo'
      disabled={history.index === -1}
      onClick={onClick}
    />
  )
}
