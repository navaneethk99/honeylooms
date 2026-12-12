'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'

// Keep one player in the layout so navigation doesn't cut the bells short.
export function SleighBells() {
  return <audio id="sleigh-bells" src="/sleigh-bells.mp3?v=2" preload="auto" />
}

export function playSleighBells() {
  const bells = document.getElementById('sleigh-bells')
  if (!(bells instanceof HTMLAudioElement)) return

  bells.currentTime = 0
  void bells.play().catch(() => {
    // Navigation should still work when the browser blocks audio.
  })
}

export function ShopNowLink({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Link href="/shop" className={className} onNavigate={playSleighBells}>
      {children}
    </Link>
  )
}
