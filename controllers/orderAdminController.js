const prisma = require("../db");
const {
  retryPaidOrderNotifications,
} = require("../services/orderNotificationService");

const FULFILLMENT_STATUSES = [
  "UNFULFILLED",
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
];
const PAID_ORDER_STATUSES = ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"];

function parseOptionalDate(value, label) {
  if (!value) {
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`${label} non valida.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error(`${label} non valida.`);
  }
  return date;
}

function createOrderAdminController({
  prismaClient = prisma,
  notificationService = { retryPaidOrderNotifications },
} = {}) {
  return {
    async listOrders(req, res) {
      try {
        const orders = await prismaClient.order.findMany({
          take: 50,
          orderBy: { createdAt: "desc" },
          include: { items: true },
        });
        return res.render("admin/orders", {
          title: "Gestione ordini",
          orders,
          fulfillmentStatuses: FULFILLMENT_STATUSES,
        });
      } catch (error) {
        console.error("Errore nel caricamento degli ordini:", error);
        req.flash("error", "Impossibile caricare gli ordini.");
        return res.redirect("/admin/dashboard");
      }
    },

    async updateFulfillment(req, res) {
      const { fulfillmentStatus } = req.body;
      const trackingNumber = String(req.body.trackingNumber || "").trim();
      const trackingUrl = String(req.body.trackingUrl || "").trim();

      if (!FULFILLMENT_STATUSES.includes(fulfillmentStatus)) {
        req.flash("error", "Stato di spedizione non valido.");
        return res.redirect("/admin/orders");
      }
      if (trackingNumber.length > 100 || trackingUrl.length > 2048) {
        req.flash("error", "I dati di tracciamento superano la lunghezza consentita.");
        return res.redirect("/admin/orders");
      }
      if (trackingUrl) {
        try {
          if (new URL(trackingUrl).protocol !== "https:") {
            throw new Error("URL non sicuro.");
          }
        } catch {
          req.flash("error", "Inserisci un URL di tracciamento HTTPS valido.");
          return res.redirect("/admin/orders");
        }
      }

      try {
        await prismaClient.order.update({
          where: { id: req.params.id },
          data: {
            fulfillmentStatus,
            trackingNumber: trackingNumber || null,
            trackingUrl: trackingUrl || null,
          },
        });
        req.flash("success", "Stato di evasione aggiornato.");
      } catch (error) {
        console.error("Errore nell'aggiornamento della spedizione:", error);
        req.flash("error", "Impossibile aggiornare la spedizione.");
      }
      return res.redirect("/admin/orders");
    },

    async updateInvoice(req, res) {
      const invoiceReference = String(req.body.invoiceReference || "").trim();
      if (invoiceReference.length > 100) {
        req.flash("error", "Il riferimento fattura è troppo lungo.");
        return res.redirect("/admin/orders");
      }

      let invoiceIssuedAt;
      let invoiceSentAt;
      try {
        invoiceIssuedAt = parseOptionalDate(
          req.body.invoiceIssuedAt,
          "La data di emissione",
        );
        invoiceSentAt = parseOptionalDate(
          req.body.invoiceSentAt,
          "La data di invio",
        );
        if ((invoiceIssuedAt || invoiceSentAt) && !invoiceReference) {
          throw new Error("Inserisci il riferimento della fattura.");
        }
        if (
          invoiceIssuedAt &&
          invoiceSentAt &&
          invoiceSentAt < invoiceIssuedAt
        ) {
          throw new Error("La data di invio precede quella di emissione.");
        }
      } catch (error) {
        req.flash("error", error.message);
        return res.redirect("/admin/orders");
      }

      try {
        await prismaClient.order.update({
          where: { id: req.params.id },
          data: {
            invoiceReference: invoiceReference || null,
            invoiceIssuedAt,
            invoiceSentAt,
          },
        });
        req.flash("success", "Dati fattura aggiornati.");
      } catch (error) {
        console.error("Errore nell'aggiornamento della fattura:", error);
        req.flash("error", "Impossibile aggiornare i dati della fattura.");
      }
      return res.redirect("/admin/orders");
    },

    async retryEmails(req, res) {
      try {
        const order = await prismaClient.order.findUnique({
          where: { id: req.params.id },
          select: { id: true, status: true },
        });
        if (!order) {
          req.flash("error", "Ordine non trovato.");
          return res.redirect("/admin/orders");
        }
        if (!PAID_ORDER_STATUSES.includes(order.status)) {
          req.flash("error", "Le notifiche possono essere ripetute solo per ordini pagati.");
          return res.redirect("/admin/orders");
        }
        await notificationService.retryPaidOrderNotifications(
          order.id,
          prismaClient,
        );
        req.flash(
          "success",
          "Tentativo eseguito; controlla lo stato delle notifiche qui sotto.",
        );
      } catch (error) {
        console.error("Errore nel reinvio delle email ordine:", error);
        req.flash("error", "Impossibile ripetere l'invio delle notifiche.");
      }
      return res.redirect("/admin/orders");
    },
  };
}

module.exports = {
  ...createOrderAdminController(),
  createOrderAdminController,
};
