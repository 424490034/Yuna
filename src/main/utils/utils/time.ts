import { formatDistanceToNow, parseISO } from 'date-fns'
import { zhCN } from 'date-fns/locale'

export function timeDifferenceFromNow(pastTimeStr: string): string {
  const pastTime = parseISO(pastTimeStr)
  return formatDistanceToNow(pastTime, { addSuffix: true, locale: zhCN })
}
