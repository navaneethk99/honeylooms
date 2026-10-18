import configPromise from '@payload-config'
import { getPayload, type Where } from 'payload'

type RouteContext = { params: Promise<{ id: string }> }

export async function POST(request: Request, { params }: RouteContext) {
  let body: { email?: unknown; accessToken?: unknown }
  try {
    body = await request.json()
    if (!body || typeof body !== 'object') throw new Error('Invalid body')
  } catch {
    return Response.json({ error: 'Invalid cancellation request.' }, { status: 400 })
  }

  try {
    const payload = await getPayload({ config: configPromise })
    const { user } = await payload.auth({ headers: request.headers })
    const { id } = await params

    if (
      !user &&
      (typeof body.email !== 'string' || !body.email ||
        typeof body.accessToken !== 'string' || !body.accessToken)
    ) {
      return Response.json({ error: 'Order access is required.' }, { status: 401 })
    }

    const ownership: Where = user
      ? { customer: { equals: user.id } }
      : { and: [
          { customerEmail: { equals: body.email } },
          { accessToken: { equals: body.accessToken } },
        ] }

    // Orders are normally admin-update-only. This controlled operation grants
    // customers only the processing COD -> cancelled transition on their own order.
    const result = await payload.update({
      collection: 'orders',
      overrideAccess: true,
      depth: 0,
      where: {
        and: [
          { id: { equals: id } },
          ownership,
          { paymentMethod: { equals: 'cod' } },
          { status: { equals: 'processing' } },
        ],
      },
      data: { status: 'cancelled' },
    })

    if (!result.docs.length || result.errors.length) {
      return Response.json(
        { error: 'This order cannot be cancelled. Only processing cash on delivery orders can be cancelled.' },
        { status: 409 },
      )
    }

    return Response.json({ success: true })
  } catch (error) {
    console.error('Error cancelling order:', error)
    return Response.json({ error: 'Unable to cancel your order.' }, { status: 500 })
  }
}
