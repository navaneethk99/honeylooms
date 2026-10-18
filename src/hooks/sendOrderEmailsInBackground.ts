import { after } from 'next/server'
import { createLocalReq, type CollectionAfterChangeHook } from 'payload'

import { sendAdminNotificationEmail } from './sendAdminNotificationEmail'
import { sendInvoiceEmail } from './sendInvoiceEmail'
import { sendOrderStatusEmail } from './sendOrderStatusEmail'

const emailHooks = [sendInvoiceEmail, sendOrderStatusEmail, sendAdminNotificationEmail]
const emailStatuses = new Set(['confirmed', 'shipped', 'completed', 'cancelled', 'refunded'])

export const sendOrderEmailsInBackground: CollectionAfterChangeHook = async (args) => {
  const { doc, previousDoc, operation, req } = args
  if (
    operation !== 'create' &&
    (previousDoc?.status === doc.status || !emailStatuses.has(doc.status))
  ) {
    return doc
  }

  const payload = req.payload
  // Preserve the event's status even if another order update happens before delivery.
  const snapshot = structuredClone(doc)
  const previousSnapshot = previousDoc ? structuredClone(previousDoc) : previousDoc

  const deliver = async (emailReq: typeof req) => {
    for (const hook of emailHooks) {
      try {
        await hook({ ...args, doc: snapshot, previousDoc: previousSnapshot, req: emailReq })
      } catch (error) {
        payload.logger.error({ err: error, msg: `Order email failed for order #${doc.id}` })
      }
    }
  }

  try {
    after(async () => {
      try {
        // The checkout transaction is finished by now. Never reuse its request.
        const emailReq = await createLocalReq({}, payload)
        const savedOrder = await payload.findByID({
          collection: 'orders',
          id: snapshot.id,
          depth: 0,
          disableErrors: true,
          req: emailReq,
          overrideAccess: true,
        })
        // An afterChange hook can run before a transaction ultimately rolls back.
        if (!savedOrder) return

        await deliver(emailReq)
      } catch (error) {
        payload.logger.error({ err: error, msg: `Background emails failed for order #${doc.id}` })
      }
    })
  } catch (error) {
    // Local API scripts have no Next.js request lifecycle. Preserve email delivery
    // there rather than starting an untracked promise that may be terminated.
    if ((error as { __NEXT_ERROR_CODE?: string }).__NEXT_ERROR_CODE !== 'E468') throw error
    await deliver(req)
  }

  return doc
}
