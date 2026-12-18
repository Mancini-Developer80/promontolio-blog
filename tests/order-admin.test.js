const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createOrderAdminController,
} = require("../controllers/orderAdminController");

function createRequest(body = {}, id = "order_1") {
  const messages = [];
  return {
    body,
    params: { id },
    messages,
    flash(type, message) {
      messages.push({ type, message });
    },
  };
}

function createResponse() {
  return {
    redirectedTo: null,
    redirect(url) {
      this.redirectedTo = url;
      return this;
    },
  };
}

test("admin can record an external invoice issued date without an email date", async () => {
  let update;
  const controller = createOrderAdminController({
    prismaClient: {
      order: {
        update: async (args) => {
          update = args;
        },
      },
    },
  });
  const req = createRequest({
    invoiceReference: "INV-2026-001",
    invoiceIssuedAt: "2026-12-01",
    invoiceSentAt: "",
  });
  const res = createResponse();

  await controller.updateInvoice(req, res);

  assert.equal(update.data.invoiceReference, "INV-2026-001");
  assert.equal(update.data.invoiceIssuedAt.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(update.data.invoiceSentAt, null);
  assert.equal(res.redirectedTo, "/admin/orders");
});

test("admin rejects unsafe tracking URLs without updating the order", async () => {
  let updateCalled = false;
  const controller = createOrderAdminController({
    prismaClient: {
      order: {
        update: async () => {
          updateCalled = true;
        },
      },
    },
  });
  const req = createRequest({
    fulfillmentStatus: "SHIPPED",
    trackingUrl: "javascript:alert(1)",
  });
  const res = createResponse();

  await controller.updateFulfillment(req, res);

  assert.equal(updateCalled, false);
  assert.equal(req.messages[0].type, "error");
  assert.equal(res.redirectedTo, "/admin/orders");
});
