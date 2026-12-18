const PAID_FROM_STATUSES = [
  "PENDING_PAYMENT",
  "PAYMENT_FAILED",
  "EXPIRED",
  "CHECKOUT_FAILED",
];
const PENDING_STATUSES = ["PENDING_PAYMENT"];

function getPaymentIntentId(paymentIntent) {
  if (typeof paymentIntent === "string") {
    return paymentIntent;
  }
  return paymentIntent?.id || null;
}

function getRefundOrderData(charge, order) {
  const refundedAmount = charge.amount_refunded;
  if (
    !Number.isInteger(refundedAmount) ||
    refundedAmount < 0 ||
    refundedAmount > order.totalAmount ||
    charge.amount !== order.totalAmount ||
    charge.currency !== order.currency
  ) {
    throw new Error(
      `Stripe refund charge ${charge.id} does not match order ${order.id}.`,
    );
  }

  return {
    status:
      refundedAmount === order.totalAmount ? "REFUNDED" : "PARTIALLY_REFUNDED",
    refundedAmount,
  };
}

function getSessionOrderData(session) {
  const customerDetails = session.customer_details || {};
  const shippingDetails = session.shipping_details || {};
  const address = shippingDetails.address || customerDetails.address || {};

  return {
    stripeCheckoutSessionId: session.id,
    stripePaymentIntentId: getPaymentIntentId(session.payment_intent),
    currency: session.currency || "eur",
    customerEmail: customerDetails.email || null,
    customerName: customerDetails.name || null,
    shippingName: shippingDetails.name || customerDetails.name || null,
    shippingLine1: address.line1 || null,
    shippingLine2: address.line2 || null,
    shippingCity: address.city || null,
    shippingPostalCode: address.postal_code || null,
    shippingState: address.state || null,
    shippingCountry: address.country || null,
  };
}

function getOrderStatus(event) {
  if (
    event.type === "checkout.session.completed" &&
    event.data.object.payment_status === "paid"
  ) {
    return "PAID";
  }
  if (event.type === "checkout.session.async_payment_succeeded") {
    return "PAID";
  }
  if (event.type === "checkout.session.async_payment_failed") {
    return "PAYMENT_FAILED";
  }
  if (event.type === "checkout.session.expired") {
    return "EXPIRED";
  }
  return null;
}

async function processStripeWebhookEvent(event, prismaClient) {
  return prismaClient.$transaction(async (transaction) => {
    const recordedEvent = await transaction.stripeWebhookEvent.createMany({
      data: [{ id: event.id, type: event.type }],
      skipDuplicates: true,
    });

    if (recordedEvent.count === 0) {
      return { duplicate: true, unmatched: false, notifyOrderId: null };
    }

    if (event.type === "charge.refunded") {
      const charge = event.data?.object;
      const paymentIntentId = getPaymentIntentId(charge?.payment_intent);
      if (!paymentIntentId) {
        return { duplicate: false, unmatched: true, notifyOrderId: null };
      }

      const order = await transaction.order.findUnique({
        where: { stripePaymentIntentId: paymentIntentId },
        select: {
          id: true,
          totalAmount: true,
          currency: true,
        },
      });
      if (!order) {
        return { duplicate: false, unmatched: true, notifyOrderId: null };
      }

      const refundData = getRefundOrderData(charge, order);
      await transaction.order.updateMany({
        where: {
          id: order.id,
          status: { in: ["PAID", "PARTIALLY_REFUNDED"] },
          refundedAmount: { lt: refundData.refundedAmount },
        },
        data: refundData,
      });

      return { duplicate: false, unmatched: false, notifyOrderId: null };
    }

    if (!event.type.startsWith("checkout.session.")) {
      return { duplicate: false, unmatched: false, notifyOrderId: null };
    }

    const session = event.data?.object;
    if (!session?.id) {
      throw new Error("Stripe Checkout webhook event has no session ID.");
    }

    const orderId =
      session.metadata?.orderId || session.client_reference_id || null;
    if (!orderId) {
      return { duplicate: false, unmatched: true, notifyOrderId: null };
    }

    const order = await transaction.order.findUnique({
      where: { id: orderId },
      select: { id: true, totalAmount: true, currency: true },
    });
    if (!order) {
      throw new Error(
        `Stripe Checkout session references unknown order ${orderId}.`,
      );
    }

    const status = getOrderStatus(event);
    if (
      status === "PAID" &&
      (session.amount_total !== order.totalAmount ||
        session.currency !== order.currency)
    ) {
      throw new Error(
        `Stripe Checkout session ${session.id} does not match order ${order.id}.`,
      );
    }

    let notifyOrderId = null;
    if (status) {
      const updated = await transaction.order.updateMany({
        where: {
          id: order.id,
          status: {
            in: status === "PAID" ? PAID_FROM_STATUSES : PENDING_STATUSES,
          },
        },
        data: { status },
      });
      if (status === "PAID" && updated.count > 0) {
        notifyOrderId = order.id;
      }
    }

    await transaction.order.update({
      where: { id: order.id },
      data: getSessionOrderData(session),
    });

    return { duplicate: false, unmatched: false, notifyOrderId };
  });
}

module.exports = { processStripeWebhookEvent };
