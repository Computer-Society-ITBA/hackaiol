import { useEffect, useRef, useState } from 'react'
import QrScanner from 'qr-scanner'
import { useTranslation } from 'react-i18next'

import { useDateFormat } from '@/components/admin/format'
import type { CheckInResult } from '@/lib/adminApi'
import { cn } from '@/lib/utils'

type Feedback = CheckInResult | { result: 'error' } | null

const TONE: Record<string, string> = {
  ok: 'border-brand-green/50 bg-brand-green text-[#072016]',
  already: 'border-brand-orange/50 bg-brand-orange text-[#2a1600]',
}
const TONE_BAD = 'border-brand-red/50 bg-brand-red text-white'

// Ported from quantum-jam-csitba (src/components/admin/CheckInScanner.tsx).
export function CheckInScanner({
  onScan,
}: {
  onScan: (token: string) => Promise<CheckInResult>
}) {
  const { t } = useTranslation()
  const formatDate = useDateFormat()
  const videoRef = useRef<HTMLVideoElement>(null)
  const onScanRef = useRef(onScan)
  const busyRef = useRef(false)
  // The last QR read and when, so the same code left in front of the
  // camera is not reported again as already checked in.
  const lastRef = useRef<{ data: string; at: number } | null>(null)
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [cameraError, setCameraError] = useState(false)

  useEffect(() => {
    onScanRef.current = onScan
  }, [onScan])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    let timer: number | undefined

    const scanner = new QrScanner(
      video,
      async (scan) => {
        if (busyRef.current) return
        const last = lastRef.current
        if (last && last.data === scan.data && Date.now() - last.at < 10000) {
          return
        }
        busyRef.current = true
        try {
          setFeedback(await onScanRef.current(scan.data))
        } catch {
          setFeedback({ result: 'error' })
        }
        lastRef.current = { data: scan.data, at: Date.now() }
        // Pause so the same QR is not processed repeatedly while in frame.
        timer = window.setTimeout(() => {
          busyRef.current = false
          setFeedback(null)
        }, 2500)
      },
      {
        preferredCamera: 'environment',
        highlightScanRegion: true,
        maxScansPerSecond: 5,
        returnDetailedScanResult: true,
      },
    )
    scanner.start().catch(() => setCameraError(true))

    return () => {
      window.clearTimeout(timer)
      scanner.stop()
      scanner.destroy()
    }
  }, [])

  if (cameraError) {
    return (
      <p role="alert" className="text-brand-red text-sm leading-5">
        {t('admin.checkin.cameraError')}
      </p>
    )
  }

  const named = feedback && 'name' in feedback ? feedback : null

  return (
    <div className="mx-auto w-full max-w-[420px]">
      <video
        ref={videoRef}
        className="aspect-square w-full rounded-lg bg-black object-cover"
        playsInline
        muted
      />
      <div aria-live="assertive" className="mt-3 min-h-16">
        {feedback && (
          <div
            className={cn(
              'rounded-lg border px-4 py-3 text-center',
              TONE[feedback.result] ?? TONE_BAD,
            )}
          >
            <p className="text-base leading-6 font-semibold">
              {feedback.result === 'ok' &&
                t('admin.checkin.result.ok', { name: feedback.name })}
              {feedback.result === 'already' &&
                t('admin.checkin.result.already', {
                  name: feedback.name,
                  time: formatDate(feedback.checkedInAt),
                })}
              {feedback.result === 'notAccepted' &&
                t('admin.checkin.result.notAccepted', { name: feedback.name })}
              {feedback.result === 'invalid' &&
                t('admin.checkin.result.invalid')}
              {feedback.result === 'error' && t('admin.checkin.result.error')}
            </p>
            {named?.team && (
              <p className="text-sm leading-5 opacity-80">{named.team}</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
