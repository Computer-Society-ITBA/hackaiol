import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CheckInScanner } from '@/components/admin/CheckInScanner'
import { useAdmin } from '@/components/admin/context'
import { useDateFormat } from '@/components/admin/format'
import { PageHeader, SURFACE_CLASSES } from '@/components/admin/ui'
import { needsQr, useSendQrs } from '@/components/admin/useSendQrs'
import { Button } from '@/components/ui/button'
import { AdminApiError, checkIn } from '@/lib/adminApi'
import { cn } from '@/lib/utils'

/**
 * Door screen: the QR scanner, who already came in, and the bulk send of
 * the check-in QR to every accepted participant who doesn't have it.
 */
export default function AdminCheckinPage() {
  const { t } = useTranslation()
  const { participants, busy, reload } = useAdmin()
  const formatDate = useDateFormat()
  const [scanning, setScanning] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const { send, progress } = useSendQrs()

  const accepted = participants.filter((p) => p.status === 'accepted')
  const pending = accepted.filter(needsQr)
  const stuck = accepted.filter((p) => p.qrClaimedAt && !p.qrSentAt)
  const sentCount = accepted.filter((p) => p.qrSentAt).length
  const arrived = useMemo(
    () =>
      participants
        .filter((p) => p.checkedInAt)
        .sort((a, b) =>
          (b.checkedInAt ?? '').localeCompare(a.checkedInAt ?? ''),
        ),
    [participants],
  )

  const handleScan = useCallback(
    async (token: string) => {
      try {
        const result = await checkIn(token)
        if (result.result === 'ok') void reload()
        return result
      } catch (err) {
        // The client already dropped the session; reloading sends the
        // admin back to sign-in.
        if (err instanceof AdminApiError && err.kind === 'unauthorized') {
          void reload()
        }
        throw err
      }
    },
    [reload],
  )

  const sendPending = () => {
    setConfirming(false)
    void send(pending.map((p) => p.email))
  }

  const sendButton =
    progress !== null ? (
      <Button disabled>{t('admin.checkin.sending', progress)}</Button>
    ) : confirming ? (
      <>
        <Button variant="outline" onClick={() => setConfirming(false)}>
          {t('admin.cancel')}
        </Button>
        <Button disabled={busy} onClick={sendPending}>
          {t('admin.checkin.sendYes', { count: pending.length })}
        </Button>
      </>
    ) : (
      <Button
        disabled={busy || pending.length === 0}
        onClick={() => setConfirming(true)}
      >
        {t('admin.checkin.sendPending', { count: pending.length })}
      </Button>
    )

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('admin.nav.checkin')}
        summary={t('admin.checkin.summary', {
          checked: arrived.length,
          accepted: accepted.length,
          sent: sentCount,
        })}
        actions={sendButton}
      />

      {stuck.length > 0 && (
        <p className="text-brand-orange text-sm leading-5">
          {t('admin.checkin.stuck', {
            count: stuck.length,
            names: stuck.map((p) => p.name || p.email).join(', '),
          })}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className={cn(SURFACE_CLASSES, 'p-5')}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-base leading-6 font-semibold text-white">
              {t('admin.checkin.scanner')}
            </h2>
            <Button
              variant={scanning ? 'outline' : 'default'}
              size="sm"
              onClick={() => setScanning((on) => !on)}
            >
              {scanning
                ? t('admin.checkin.stopCamera')
                : t('admin.checkin.startCamera')}
            </Button>
          </div>
          {scanning ? (
            <CheckInScanner onScan={handleScan} />
          ) : (
            <p className="text-brand-text-dim text-sm leading-5">
              {t('admin.checkin.scannerHint')}
            </p>
          )}
        </section>

        <section className={cn(SURFACE_CLASSES, 'p-5')}>
          <h2 className="mb-3 text-base leading-6 font-semibold text-white">
            {t('admin.checkin.arrived', { count: arrived.length })}
          </h2>
          {arrived.length === 0 ? (
            <p className="text-brand-text-dim text-sm leading-5">
              {t('admin.checkin.noneYet')}
            </p>
          ) : (
            <ul className="divide-y divide-white/[0.06]">
              {arrived.map((p) => (
                <li
                  key={p.email}
                  className="flex items-center justify-between gap-3 py-2 text-sm leading-5"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-white">
                      {p.name || p.email}
                    </span>
                    <span className="text-brand-text-dim block truncate text-xs leading-4">
                      {p.team?.name ?? t('admin.teams.none')}
                    </span>
                  </span>
                  <span className="text-brand-text-dim shrink-0 tabular-nums">
                    {formatDate(p.checkedInAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
