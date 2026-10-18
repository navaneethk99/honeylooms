import { beforeEach, describe, expect, it, vi } from 'vitest'

const payloadMock = vi.hoisted(() => ({ auth: vi.fn(), update: vi.fn() }))

vi.mock('@payload-config', () => ({ default: Promise.resolve({}) }))
vi.mock('payload', () => ({ getPayload: vi.fn().mockResolvedValue(payloadMock) }))

import { POST } from '@/app/api/orders/[id]/cancel/route'

const cancel = (body: unknown = {}) => POST(
  new Request('http://localhost/api/orders/7/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }),
  { params: Promise.resolve({ id: '7' }) },
)

describe('customer order cancellation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    payloadMock.auth.mockResolvedValue({ user: { id: 42, roles: ['customer'] } })
    payloadMock.update.mockResolvedValue({ docs: [{ id: 7, status: 'cancelled' }], errors: [] })
  })

  it('only updates the signed-in customer’s processing COD order and ignores supplied fields', async () => {
    const response = await cancel({ customer: 99, status: 'completed', paymentMethod: 'cashfree' })

    expect(response.status).toBe(200)
    expect(payloadMock.update).toHaveBeenCalledWith(expect.objectContaining({
      collection: 'orders',
      data: { status: 'cancelled' },
      where: { and: [
        { id: { equals: '7' } },
        { customer: { equals: 42 } },
        { paymentMethod: { equals: 'cod' } },
        { status: { equals: 'processing' } },
      ] },
    }))
  })

  it('requires both email and token for guest cancellations', async () => {
    payloadMock.auth.mockResolvedValue({ user: null })
    for (const body of [{}, { email: 'guest@example.com' }, { accessToken: 'token' }, { email: {}, accessToken: 'token' }]) {
      expect((await cancel(body)).status).toBe(401)
    }
    expect(payloadMock.update).not.toHaveBeenCalled()
  })

  it('constrains guest cancellations to the email and token on the order', async () => {
    payloadMock.auth.mockResolvedValue({ user: null })
    expect((await cancel({ email: 'guest@example.com', accessToken: 'secret' })).status).toBe(200)
    expect(payloadMock.update.mock.calls[0][0].where.and).toContainEqual({ and: [
      { customerEmail: { equals: 'guest@example.com' } },
      { accessToken: { equals: 'secret' } },
    ] })
  })

  it('does not allow guest credentials to override signed-in ownership', async () => {
    await cancel({ email: 'other@example.com', accessToken: 'other-token' })
    expect(payloadMock.update.mock.calls[0][0].where.and).toContainEqual({ customer: { equals: 42 } })
  })

  it('reports failure if no eligible order matched or the update failed', async () => {
    for (const result of [{ docs: [], errors: [] }, { docs: [], errors: [{ message: 'Update failed' }] }]) {
      payloadMock.update.mockResolvedValue(result)
      const response = await cancel()
      expect(response.status).toBe(409)
      expect(await response.json()).not.toHaveProperty('success')
    }
  })

  it('rejects malformed request bodies', async () => {
    expect((await cancel(null)).status).toBe(400)
    expect(payloadMock.update).not.toHaveBeenCalled()
  })
})
