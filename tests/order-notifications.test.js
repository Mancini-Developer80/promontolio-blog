const test = require("node:test");
const assert = require("node:assert/strict");
const {
  sendPaidOrderNotifications,
} = require("../services/orderNotificationService");
const {
  buildOrderEmailContent,
} = require("../services/emailService");

function createOrderPrismaMock() {
  const order = {
    id: "order_1",
    status: "PAID",
    locale: "de",
    currency: "eur",
    subtotalAmount: 9600,
    shippingAmount: 590,
    totalAmount: 10190,
    customerEmail: "kunde@example.com",
    customerName: "Test Kunde",
    shippingName: "Test Kunde",
    shippingLine1: "Example Street 1",
    shippingLine2: null,
    shippingCity: "Berlin",
    shippingPostalCode: "10115",
    shippingState: null,
    shippingCountry: "DE",
    items: [
      {
        productName: "Olivenöl <script>alert(1)</script>",
        quantity: 1,
        lineTotal: 9600,
      },
    ],
    customerEmailStatus: "PENDING",
    internalEmailStatus: "PENDING",
  };
  const calls = [];

  return {
    order,
    calls,
    prisma: {
      order: {
        findUnique: async () => order,
        updateMany: async ({ where, data }) => {
          const statusField = Object.keys(where).find((key) =>
            key.endsWith("EmailStatus"),
          );
          const allowed = where[statusField].in;
          if (!allowed.includes(order[statusField])) {
            return { count: 0 };
          }
          Object.assign(order, data);
          calls.push({ method: "claim", field: statusField });
          return { count: 1 };
        },
        update: async ({ data }) => {
          const statusField = Object.keys(data).find((key) =>
            key.endsWith("EmailStatus"),
          );
          Object.assign(order, data);
          calls.push({ method: "update", field: statusField, data });
        },
      },
    },
  };
}

test("paid order notifications are delivered once and statuses are persisted", async () => {
  const { order, calls, prisma } = createOrderPrismaMock();
  const sent = [];
  const emailSenders = {
    customer: async () => sent.push("customer"),
    internal: async () => sent.push("internal"),
  };

  await sendPaidOrderNotifications("order_1", prisma, emailSenders);
  await sendPaidOrderNotifications("order_1", prisma, emailSenders);

  assert.deepEqual(sent.sort(), ["customer", "internal"]);
  assert.equal(order.customerEmailStatus, "SENT");
  assert.equal(order.internalEmailStatus, "SENT");
  assert.ok(order.customerEmailSentAt instanceof Date);
  assert.ok(order.internalEmailSentAt instanceof Date);
  assert.equal(calls.filter((call) => call.method === "claim").length, 2);
});

test("failed customer notification records the error while internal email proceeds", async () => {
  const { order, prisma } = createOrderPrismaMock();

  await sendPaidOrderNotifications("order_1", prisma, {
    customer: async () => {
      throw new Error("SMTP unavailable");
    },
    internal: async () => {},
  });

  assert.equal(order.customerEmailStatus, "FAILED");
  assert.equal(order.customerEmailError, "SMTP unavailable");
  assert.equal(order.internalEmailStatus, "SENT");
});

test("refunded orders can still retry a failed payment confirmation", async () => {
  const { order, prisma } = createOrderPrismaMock();
  order.status = "REFUNDED";
  order.customerEmailStatus = "FAILED";
  order.internalEmailStatus = "SENT";
  let customerSent = false;

  await sendPaidOrderNotifications("order_1", prisma, {
    customer: async () => {
      customerSent = true;
    },
    internal: async () => {},
  });

  assert.equal(customerSent, true);
  assert.equal(order.customerEmailStatus, "SENT");
  assert.equal(order.internalEmailStatus, "SENT");
});

test("order email escapes product content and includes the localized totals", () => {
  const { order } = createOrderPrismaMock();
  const content = buildOrderEmailContent(order);

  assert.match(content.subject, /Bestellung/);
  assert.match(content.html, /&lt;script&gt;/);
  assert.doesNotMatch(content.html, /<script>/);
  assert.match(content.text, /101,90\s?€/);
});
