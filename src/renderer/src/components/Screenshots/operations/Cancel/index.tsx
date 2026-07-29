import React, { ReactElement, useCallback } from 'react'
import useCall from '../../hooks/useCall'
import useLang from '../../hooks/useLang'
import useReset from '../../hooks/useReset'
import ScreenshotsButton from '../../ScreenshotsButton'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function Cancel (): ReactElement<any> {
  const call = useCall()
  const reset = useReset()
  const lang = useLang()

  const onClick = useCallback(() => {
    call('onCancel')
    reset()
  }, [call, reset])

  return <ScreenshotsButton title={lang.operation_cancel_title} icon='icon-cancel' onClick={onClick} />
}
