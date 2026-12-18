const Stripe = require("stripe");
const prisma = require("../db");
const {
  processStripeWebhookEvent,
} = require("../services/stripeWebhookService");
const {
  sendPaidOrderNotifications,
} = require("../services/orderNotificationService");

function createStripeWebhookHandler({
  prismaClient = prisma,
  stripeFactory = Stripe,
  orderNotificationService = { sendPaidOrderNotifications },
  getStripeConfig = () => ({
    secretKey: process.env.STRIPE_SECRET_KEY,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
  }),
} = {}) {
  return async (req, res) => {
    const { secretKey, webhookSecret } = getStripeConfig();
    if (!secretKey || !webhookSecret) {
      console.error("Stripe webhook credentials are not configured.");
      return res.status(503).json({ error: "Webhook non configurato." });
    }

    const signature = req.get("stripe-signature");
    if (!Buffer.isBuffer(req.body) || !signature) {
      return res.status(400).json({ error: "Richiesta webhook non valida." });
    }

    let event;
    try {
      const stripe = stripeFactory(secretKey);
      event = stripe.webhooks.constructEvent(
        req.body,
        signature,
        webhookSecret,
      );
    } catch (error) {
      console.warn("Firma del webhook Stripe non valida:", error.message);
      return res.status(400).json({ error: "Firma webhook non valida." });
    }

    try {
      const result = await processStripeWebhookEvent(event, prismaClient);
      if (result.unmatched) {
        console.warn(
          `Evento Stripe ${event.id} non associato a un ordine locale.`,
        );
      }
      if (result.notifyOrderId) {
        await orderNotificationService.sendPaidOrderNotifications(
          result.notifyOrderId,
          prismaClient,
        );
      }
      return res.sendStatus(200);
    } catch (error) {
      console.error("Errore nella gestione del webhook Stripe:", error);
      return res.status(500).json({ error: "Errore nella gestione webhook." });
    }
  };
}

module.exports = { createStripeWebhookHandler };
