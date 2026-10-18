import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CollectionAfterChangeHook } from 'payload'

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  createLocalReq: vi.fn(),
  invoice: vi.fn(),
  status: vi.fn(),
  admin: vi.fn(),
}))

vi.mock('next/server', () => ({ after: mocks.after }))
vi.mock('payload', () => ({ createLocalReq: mocks.createLocalReq }))
vi.mock('@/hooks/sendInvoiceEmail', () => ({ sendInvoiceEmail: mocks.invoice }))
vi.mock('@/hooks/sendOrderStatusEmail', () => ({ sendOrderStatusEmail: mocks.status }))
vi.mock('@/hooks/sendAdminNotificationEmail', () => ({ sendAdminNotificationEmail: mocks.admin }))

import { sendOrderEmailsInBackground } from '@/hooks/sendOrderEmailsInBackground'

describe('background order emails', () => {
  const payload = { findByID: vi.fn(), logger: { error: vi.fn() } }
  const freshReq = { payload }
  const makeArgs = (operation = 'create', status = 'processing', previousStatus?: string) => ({
    doc: { id: 7, status, paymentMethod: 'cod' },
    previousDoc: previousStatus ? { id: 7, status: previousStatus } : undefined,
    operation,
    req: { payload, transactionID: 'checkout-transaction' },
  }) as unknown as Parameters<CollectionAfterChangeHook>[0]
  const runBackground = async () => mocks.after.mock.calls[0][0]()

  beforeEach(() => {
    vi.resetAllMocks()
    mocks.createLocalReq.mockResolvedValue(freshReq)
    payload.findByID.mockResolvedValue({ id: 7 })
  })

  it('returns the order without starting invoice generation or email delivery', async () => {
    const args = makeArgs()
    expect(await sendOrderEmailsInBackground(args)).toBe(args.doc)
    expect(mocks.after).toHaveBeenCalledOnce()
    expect(mocks.invoice).not.toHaveBeenCalled()
    expect(mocks.status).not.toHaveBeenCalled()
    expect(mocks.admin).not.toHaveBeenCalled()
    expect(payload.findByID).not.toHaveBeenCalled()

    await runBackground()

    for (const hook of [mocks.invoice, mocks.status, mocks.admin]) {
      expect(hook).toHaveBeenCalledOnce()
      expect(hook.mock.calls[0][0].req).toBe(freshReq)
      expect(hook.mock.calls[0][0].req.transactionID).toBeUndefined()
    }
  })

  it('preserves the original event while the order changes', async () => {
    const args = makeArgs('update', 'cancelled', 'processing')
    await sendOrderEmailsInBackground(args)
    args.doc.status = 'refunded'
    args.previousDoc.status = 'confirmed'
    await runBackground()

    expect(mocks.status).toHaveBeenCalledWith(expect.objectContaining({
      doc: expect.objectContaining({ status: 'cancelled' }),
      previousDoc: expect.objectContaining({ status: 'processing' }),
    }))
  })

  it('does not schedule emails for unrelated order edits', async () => {
    await sendOrderEmailsInBackground(makeArgs('update', 'processing', 'processing'))
    await sendOrderEmailsInBackground(makeArgs('update', 'refund_requested', 'completed'))
    expect(mocks.after).not.toHaveBeenCalled()
  })

  it('does not email an order that failed to persist', async () => {
    payload.findByID.mockResolvedValue(null)
    await sendOrderEmailsInBackground(makeArgs())
    await runBackground()
    expect(mocks.invoice).not.toHaveBeenCalled()
    expect(mocks.admin).not.toHaveBeenCalled()
  })

  it('isolates email failures so other recipients still get their emails', async () => {
    mocks.invoice.mockRejectedValue(new Error('SMTP unavailable'))
    await sendOrderEmailsInBackground(makeArgs())
    await expect(runBackground()).resolves.toBeUndefined()
    expect(payload.logger.error).toHaveBeenCalledOnce()
    expect(mocks.status).toHaveBeenCalledOnce()
    expect(mocks.admin).toHaveBeenCalledOnce()
  })

  it('preserves delivery for Local API scripts outside a Next.js request', async () => {
    mocks.after.mockImplementation(() => {
      throw Object.assign(new Error('Outside request scope'), { __NEXT_ERROR_CODE: 'E468' })
    })
    const args = makeArgs()
    await sendOrderEmailsInBackground(args)
    expect(mocks.invoice).toHaveBeenCalledWith(expect.objectContaining({ req: args.req }))
    expect(mocks.admin).toHaveBeenCalledOnce()
  })
})
