const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createStripeWebhookHandler,
} = require("../controllers/stripeWebhookController");
const {
  processStripeWebhookEvent,
} = require("../services/stripeWebhookService");

function createWebhookEvent(overrides = {}) {
  return {
    id: "evt_paid",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test",
        metadata: { orderId: "order_1" },
        payment_status: "paid",
        payment_intent: "pi_test",
        amount_total: 10190,
        currency: "eur",
        customer_details: {
          email: "customer@example.com",
          name: "Test Customer",
        },
        shipping_details: {
          name: "Test Customer",
          address: {
            line1: "Example Street 1",
            line2: null,
            city: "Berlin",
            postal_code: "10115",
            state: null,
            country: "DE",
          },
        },
      },
    },
    ...overrides,
  };
}

function createPrismaMock({ insertedEventCount = 1 } = {}) {
  const calls = { updateMany: [], update: [], findUnique: [] };
  const transaction = {
    stripeWebhookEvent: {
      createMany: async () => ({ count: insertedEventCount }),
    },
    order: {
      findUnique: async (args) => {
        calls.findUnique.push(args);
        return {
          id: "order_1",
          totalAmount: 10190,
          currency: "eur",
        };
      },
      updateMany: async (args) => {
        calls.updateMany.push(args);
        return { count: 1 };
      },
      update: async (args) => {
        calls.update.push(args);
      },
    },
  };

  return {
    calls,
    $transaction: (callback) => callback(transaction),
  };
}

function createRequest(body = Buffer.from("{}"), signature = "sig_test") {
  return {
    body,
    get(name) {
      return name === "stripe-signature" ? signature : undefined;
    },
  };
}

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    sendStatus(code) {
      this.statusCode = code;
      return this;
    },
  };
}

test("paid Checkout webhook updates the linked order and shipping details", async () => {
  const prisma = createPrismaMock();

  await processStripeWebhookEvent(createWebhookEvent(), prisma);

  assert.equal(prisma.calls.findUnique.length, 1);
  assert.deepEqual(prisma.calls.updateMany[0].where.status.in, [
    "PENDING_PAYMENT",
    "PAYMENT_FAILED",
    "EXPIRED",
    "CHECKOUT_FAILED",
  ]);
  assert.equal(prisma.calls.updateMany[0].data.status, "PAID");
  assert.equal(
    prisma.calls.update[0].data.stripeCheckoutSessionId,
    "cs_test",
  );
  assert.equal(prisma.calls.update[0].data.stripePaymentIntentId, "pi_test");
  assert.equal(prisma.calls.update[0].data.shippingCountry, "DE");
});

test("duplicate Stripe webhook events do not update orders again", async () => {
  const prisma = createPrismaMock({ insertedEventCount: 0 });

  const result = await processStripeWebhookEvent(createWebhookEvent(), prisma);

  assert.deepEqual(result, {
    duplicate: true,
    unmatched: false,
    notifyOrderId: null,
  });
  assert.equal(prisma.calls.findUnique.length, 0);
  assert.equal(prisma.calls.update.length, 0);
});

test("expired Checkout sessions only transition pending orders", async () => {
  const prisma = createPrismaMock();
  const event = createWebhookEvent({
    id: "evt_expired",
    type: "checkout.session.expired",
    data: {
      object: {
        id: "cs_test",
        metadata: { orderId: "order_1" },
        currency: "eur",
      },
    },
  });

  await processStripeWebhookEvent(event, prisma);

  assert.deepEqual(prisma.calls.updateMany[0].where.status.in, [
    "PENDING_PAYMENT",
  ]);
  assert.equal(prisma.calls.updateMany[0].data.status, "EXPIRED");
});

test("paid Checkout session amount must match the persisted order total", async () => {
  const prisma = createPrismaMock();
  const event = createWebhookEvent({
    data: {
      object: {
        ...createWebhookEvent().data.object,
        amount_total: 500,
      },
    },
  });

  await assert.rejects(
    processStripeWebhookEvent(event, prisma),
    /does not match order/,
  );
  assert.equal(prisma.calls.update.length, 0);
});

test("charge.refunded records partial and full refunds without downgrading later events", async () => {
  const prisma = createPrismaMock();
  const event = {
    id: "evt_refund",
    type: "charge.refunded",
    data: {
      object: {
        id: "ch_test",
        payment_intent: "pi_test",
        amount: 10190,
        amount_refunded: 500,
        currency: "eur",
      },
    },
  };

  await processStripeWebhookEvent(event, prisma);

  assert.deepEqual(prisma.calls.findUnique[0].where, {
    stripePaymentIntentId: "pi_test",
  });
  assert.equal(prisma.calls.updateMany[0].data.status, "PARTIALLY_REFUNDED");
  assert.equal(prisma.calls.updateMany[0].data.refundedAmount, 500);
  assert.deepEqual(prisma.calls.updateMany[0].where.status.in, [
    "PAID",
    "PARTIALLY_REFUNDED",
  ]);
  assert.deepEqual(prisma.calls.updateMany[0].where.refundedAmount, { lt: 500 });

  const fullRefund = createWebhookEvent({
    id: "evt_full_refund",
    type: "charge.refunded",
    data: {
      object: {
        id: "ch_test",
        payment_intent: { id: "pi_test" },
        amount: 10190,
        amount_refunded: 10190,
        currency: "eur",
      },
    },
  });
  const fullRefundPrisma = createPrismaMock();
  await processStripeWebhookEvent(fullRefund, fullRefundPrisma);
  assert.equal(
    fullRefundPrisma.calls.updateMany[0].data.status,
    "REFUNDED",
  );
});

test("webhook handler verifies the Stripe signature before processing", async () => {
  const event = {
    id: "evt_other",
    type: "customer.created",
  };
  const prisma = createPrismaMock();
  let verifiedArguments;
  const handler = createStripeWebhookHandler({
    prismaClient: prisma,
    stripeFactory: () => ({
      webhooks: {
        constructEvent(...args) {
          verifiedArguments = args;
          return event;
        },
      },
    }),
    getStripeConfig: () => ({
      secretKey: "sk_test_example",
      webhookSecret: "whsec_example",
    }),
  });
  const requestBody = Buffer.from('{"id":"evt_other"}');
  const req = createRequest(requestBody);
  const res = createResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(verifiedArguments, [
    requestBody,
    "sig_test",
    "whsec_example",
  ]);
});

test("paid webhook triggers order notifications after the order transaction", async () => {
  const notificationCalls = [];
  const handler = createStripeWebhookHandler({
    prismaClient: createPrismaMock(),
    stripeFactory: () => ({
      webhooks: {
        constructEvent: () => createWebhookEvent(),
      },
    }),
    orderNotificationService: {
      sendPaidOrderNotifications: async (...args) =>
        notificationCalls.push(args),
    },
    getStripeConfig: () => ({
      secretKey: "sk_test_example",
      webhookSecret: "whsec_example",
    }),
  });
  const res = createResponse();

  await handler(createRequest(), res);

  assert.equal(res.statusCode, 200);
  assert.equal(notificationCalls.length, 1);
  assert.equal(notificationCalls[0][0], "order_1");
});

test("webhook handler rejects an invalid signature", async () => {
  const handler = createStripeWebhookHandler({
    prismaClient: createPrismaMock(),
    stripeFactory: () => ({
      webhooks: {
        constructEvent() {
          throw new Error("signature mismatch");
        },
      },
    }),
    getStripeConfig: () => ({
      secretKey: "sk_test_example",
      webhookSecret: "whsec_example",
    }),
  });
  const res = createResponse();

  await handler(createRequest(), res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: "Firma webhook non valida." });
});
