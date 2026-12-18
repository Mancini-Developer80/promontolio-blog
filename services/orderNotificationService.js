const prisma = require("../db");
const {
  sendOrderConfirmation,
  sendOrderNotification,
} = require("./emailService");

const PAID_ORDER_STATUSES = [
  "PAID",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
];

async function deliverNotification(order, statusField, sender, prismaClient) {
  const sentAtField =
    statusField === "customerEmailStatus"
      ? "customerEmailSentAt"
      : "internalEmailSentAt";
  const attemptedAtField =
    statusField === "customerEmailStatus"
      ? "customerEmailAttemptedAt"
      : "internalEmailAttemptedAt";
  const errorField =
    statusField === "customerEmailStatus"
      ? "customerEmailError"
      : "internalEmailError";
  const claim = await prismaClient.order.updateMany({
    where: {
      id: order.id,
      [statusField]: { in: ["PENDING", "FAILED"] },
    },
    data: {
      [statusField]: "SENDING",
      [attemptedAtField]: new Date(),
      [errorField]: null,
    },
  });

  if (claim.count === 0) {
    return;
  }

  try {
    await sender(order);
  } catch (error) {
    await prismaClient.order.update({
      where: { id: order.id },
      data: {
        [statusField]: "FAILED",
        [errorField]: String(error.message || error).slice(0, 500),
      },
    });
    console.error(`Errore invio notifica ordine ${order.id}:`, error);
    return;
  }

  await prismaClient.order.update({
    where: { id: order.id },
    data: {
      [statusField]: "SENT",
      [sentAtField]: new Date(),
      [errorField]: null,
    },
  });
}

async function sendPaidOrderNotifications(
  orderId,
  prismaClient = prisma,
  emailSenders = {
    customer: sendOrderConfirmation,
    internal: sendOrderNotification,
  },
) {
  const order = await prismaClient.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });

  if (!order || !PAID_ORDER_STATUSES.includes(order.status)) {
    return;
  }

  await Promise.all([
    deliverNotification(
      order,
      "customerEmailStatus",
      emailSenders.customer,
      prismaClient,
    ),
    deliverNotification(
      order,
      "internalEmailStatus",
      emailSenders.internal,
      prismaClient,
    ),
  ]);
}

async function retryPaidOrderNotifications(orderId, prismaClient = prisma) {
  const staleSendingBefore = new Date(Date.now() - 15 * 60 * 1000);
  await Promise.all([
    prismaClient.order.updateMany({
      where: {
        id: orderId,
        OR: [
          { customerEmailStatus: "FAILED" },
          {
            customerEmailStatus: "SENDING",
            customerEmailAttemptedAt: { lt: staleSendingBefore },
          },
        ],
      },
      data: { customerEmailStatus: "PENDING", customerEmailError: null },
    }),
    prismaClient.order.updateMany({
      where: {
        id: orderId,
        OR: [
          { internalEmailStatus: "FAILED" },
          {
            internalEmailStatus: "SENDING",
            internalEmailAttemptedAt: { lt: staleSendingBefore },
          },
        ],
      },
      data: { internalEmailStatus: "PENDING", internalEmailError: null },
    }),
  ]);

  await sendPaidOrderNotifications(orderId, prismaClient);
}

module.exports = {
  sendPaidOrderNotifications,
  retryPaidOrderNotifications,
};
