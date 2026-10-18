'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

type Props = {
  accessToken?: string
  email?: string
  orderId: string
}

export function CancelOrder({ accessToken, email, orderId }: Props) {
  const router = useRouter()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isCancelled, setIsCancelled] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const keepOrderRef = useRef<HTMLButtonElement>(null)

  const cancelOrder = async () => {
    if (isSubmitting) return

    setIsSubmitting(true)
    try {
      const response = await fetch(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken, email }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Unable to cancel your order.')

      setIsOpen(false)
      setIsCancelled(true)
      toast.success('Your order has been cancelled.')
      router.refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to cancel your order.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="border-b border-[#24231f]/20 py-5">
      {isCancelled ? (
        <p role="status" className="text-sm text-[#38624a]">
          Your order has been cancelled.
        </p>
      ) : (
        <Dialog
          open={isOpen}
          onOpenChange={(open) => {
            if (!isSubmitting) setIsOpen(open)
          }}
        >
          <DialogTrigger asChild>
            <button
              type="button"
              disabled={isSubmitting}
              className="text-sm text-[#8a4b3c] hover:cursor-pointer underline underline-offset-4 transition-colors hover:text-[#24231f] disabled:cursor-wait disabled:opacity-50"
            >
              Cancel order
            </button>
          </DialogTrigger>
          <DialogContent
            role="alertdialog"
            showCloseButton={!isSubmitting}
            className="rounded-none border-[#24231f]/20 bg-[#faf8f5] p-6 sm:max-w-md sm:p-8"
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              keepOrderRef.current?.focus()
            }}
            onInteractOutside={(event) => event.preventDefault()}
            onEscapeKeyDown={(event) => {
              if (isSubmitting) event.preventDefault()
            }}
          >
            <DialogHeader className="gap-3 text-left">
              <DialogTitle className="font-dream-orphanage text-3xl font-normal text-[#24231f]">
                Cancel your order?
              </DialogTitle>
              <DialogDescription className="leading-relaxed text-[#6c675d]">
                Are you sure you want to cancel this order? This action cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-4 gap-3">
              <Button
                ref={keepOrderRef}
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => setIsOpen(false)}
                className="rounded-none border-[#24231f]/20 bg-transparent text-[#24231f]"
              >
                Keep order
              </Button>
              <Button
                type="button"
                disabled={isSubmitting}
                onClick={cancelOrder}
                className="rounded-none bg-[#8a4b3c] text-white hover:bg-[#743e32]"
              >
                {isSubmitting ? 'Cancelling order…' : 'Yes, cancel order'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
