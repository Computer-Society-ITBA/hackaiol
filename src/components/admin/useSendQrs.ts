import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useAdmin } from '@/components/admin/context'
import { AdminApiError, sendQr, type AdminSignup } from '@/lib/adminApi'

/**
 * Whether a participant should get the check-in QR in a bulk send. Same
 * rule as qrBlock in functions/src/lib/qrPolicy.ts without resend.
 */
export function needsQr(p: AdminSignup): boolean {
  return (
    p.status === 'accepted' &&
    Boolean(p.teamId) &&
    !p.qrSentAt &&
    !p.qrClaimedAt
  )
}

export type SendProgress = { done: number; total: number }

/**
 * Sends the check-in QR to several participants, one at a time, so the
 * server's claim per participant keeps a double click or a second admin
 * from sending anyone two emails. Reloads once at the end and reports how
 * many went out.
 */
export function useSendQrs(): {
  send: (emails: string[]) => Promise<void>
  progress: SendProgress | null
} {
  const { t } = useTranslation()
  const { run, notify } = useAdmin()
  const [progress, setProgress] = useState<SendProgress | null>(null)

  const send = async (emails: string[]) => {
    let sent = 0
    let failed = 0
    setProgress({ done: 0, total: emails.length })
    const ok = await run(async () => {
      for (const [index, email] of emails.entries()) {
        try {
          if ((await sendQr(email)) === 'sent') sent++
        } catch (err) {
          if (err instanceof AdminApiError && err.kind === 'unauthorized') {
            throw err
          }
          failed++
        }
        setProgress({ done: index + 1, total: emails.length })
      }
    })
    setProgress(null)
    if (!ok) return
    notify(
      failed
        ? t('admin.checkin.sentSome', { sent, total: emails.length, failed })
        : t('admin.checkin.sentAll', { count: sent }),
    )
  }

  return { send, progress }
}
