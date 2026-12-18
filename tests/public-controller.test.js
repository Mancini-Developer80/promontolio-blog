const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const publicController = require("../controllers/publicController");

function createRequest(body = {}, route = "/") {
  return {
    body,
    res: { locals: { locale: "it" } },
    query: {},
  };
}

function createResponse() {
  return {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    jsonBody: null,
    json(body) {
      this.jsonBody = body;
      return this;
    },
    rendered: null,
    render(view, data) {
      this.rendered = { view, data };
      return this;
    },
    redirectedTo: null,
    redirect(url) {
      this.redirectedTo = url;
      return this;
    },
  };
}

test("contact form rejects incomplete data without sending an email", async () => {
  const req = createRequest({ name: "Giuseppe", email: "" });
  const res = createResponse();

  await publicController.handleContactForm(req, res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.jsonBody, {
    success: false,
    message: "Compila tutti i campi obbligatori.",
  });
});

test("subscription rejects missing consent", async () => {
  const req = createRequest({ email: "person@example.com", consent: false });
  const res = createResponse();

  await publicController.postSubscribe(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.rendered.view, "index");
  assert.equal(
    res.rendered.data.error,
    "Il consenso al trattamento dei dati è obbligatorio.",
  );
});

test("subscription rejects a missing email after consent", async () => {
  const req = createRequest({ consent: true });
  const res = createResponse();

  await publicController.postSubscribe(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.rendered.view, "index");
  assert.equal(
    res.rendered.data.error,
    "Inserisci un indirizzo email valido.",
  );
});

test("subscription rejects malformed email without touching the database", async () => {
  const req = createRequest({
    email: "not-an-email",
    consent: true,
    source: "landing_page_guide",
  });
  const res = createResponse();

  await publicController.postSubscribe(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.rendered.view, "landingPage");
  assert.equal(
    res.rendered.data.error,
    "Inserisci un indirizzo email valido.",
  );
});

test("valid subscription exposes the guide download even if confirmation email fails", async () => {
  const req = createRequest({
    email: "person@example.com",
    consent: "true",
    source: "landing_page_guide",
  });
  req.protocol = "http";
  req.get = () => "localhost:3000";
  const res = createResponse();
  const updates = [];
  const dependencies = {
    prismaClient: {
      lead: {
        upsert: async () => ({ id: "lead-test" }),
        update: async (args) => updates.push(args),
      },
    },
    sendLeadConfirmation: async () => {
      throw new Error("SMTP unavailable");
    },
  };

  await publicController.postSubscribe(req, res, dependencies);

  assert.equal(res.statusCode, 200);
  assert.equal(res.rendered.view, "thanks");
  assert.equal(
    res.rendered.data.downloadUrl,
    "/download/promontolio-guida-olio-evo-gargano-it.pdf",
  );
  assert.match(res.rendered.data.message, /non siamo riusciti a inviare/);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].data.emailSendAttempts.increment, 1);
  assert.equal(updates[0].data.emailLastError, "SMTP unavailable");
});

test("guide download sends an internal notification only after a successful transfer", async () => {
  const fileName = "promontolio-guida-olio-evo-gargano-it.pdf";
  const req = { params: { fileName } };
  const res = {
    headersSent: false,
    statusCode: 200,
    download: (_path, responseFileName, callback) => {
      assert.equal(responseFileName, fileName);
      callback(null);
    },
  };
  const notifications = [];

  publicController.downloadGuide(req, res, assert.fail, {
    sendGuideDownloadNotification: async (...args) => {
      notifications.push(args);
    },
  });
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(notifications, [[fileName, "it"]]);
});

test("guide download does not notify for partial transfers", async () => {
  const fileName = "promontolio-guida-olio-evo-gargano-it.pdf";
  const req = { params: { fileName } };
  const res = {
    headersSent: false,
    statusCode: 206,
    download: (_path, _responseFileName, callback) => callback(null),
  };
  let notified = false;

  publicController.downloadGuide(req, res, assert.fail, {
    sendGuideDownloadNotification: async () => {
      notified = true;
    },
  });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(notified, false);
});

for (const [locale, fileName] of [
  ["it", "promontolio-guida-olio-evo-gargano-it.pdf"],
  ["de", "promontolio-olivenoel-guide-gargano-de.pdf"],
]) {
  test(`subscription confirmation delivers the ${locale} guide`, async () => {
    const token = "test-confirmation-token";
    const lead = {
      id: "lead-test",
      email: "person@example.com",
      locale,
      source: "landing_page_guide",
      status: "PENDING",
      confirmationTokenExpires: new Date(Date.now() + 60_000),
    };
    const req = createRequest();
    req.params = { token };
    req.protocol = "https";
    req.get = () => "promontolio.example";
    const res = createResponse();
    let deliveredPdfPath;
    let deliveredDownloadUrl;
    const dependencies = {
      prismaClient: {
        lead: {
          findUnique: async ({ where }) => {
            assert.equal(
              where.confirmationTokenHash,
              crypto.createHash("sha256").update(token).digest("hex"),
            );
            return lead;
          },
          update: async () => {},
        },
      },
      sendWelcomePDF: async (_email, pdfPath, _locale, _unsubscribeUrl, downloadUrl) => {
        deliveredPdfPath = pdfPath;
        deliveredDownloadUrl = downloadUrl;
      },
      sendLeadNotification: async () => {},
    };

    const previousAppUrl = process.env.APP_URL;
    process.env.APP_URL = "https://promontolio.example";
    try {
      await publicController.confirmSubscription(req, res, dependencies);
    } finally {
      if (previousAppUrl === undefined) {
        delete process.env.APP_URL;
      } else {
        process.env.APP_URL = previousAppUrl;
      }
    }

    assert.equal(res.statusCode, 200);
    assert.equal(path.basename(deliveredPdfPath), fileName);
    assert.equal(
      fs.existsSync(deliveredPdfPath),
      true,
      `Missing guide PDF: ${deliveredPdfPath}`,
    );
    assert.equal(
      deliveredDownloadUrl,
      `https://promontolio.example/download/${fileName}`,
    );
    assert.equal(res.rendered.data.downloadUrl, `/download/${fileName}`);
  });
}

test("success page redirects home when Stripe session id is missing", async () => {
  const req = createRequest();
  const res = createResponse();

  await publicController.getSuccess(req, res);

  assert.equal(res.redirectedTo, "/");
});

test("checkout rejects an empty cart before contacting Stripe", async () => {
  const req = createRequest({ items: [] });
  const res = createResponse();

  await publicController.createCheckoutSession(req, res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.jsonBody, { error: "Il carrello è vuoto." });
});

test("checkout persists server-priced order before creating the Stripe session", async () => {
  const req = createRequest({
    items: [{ id: "oil-bundle-6", quantity: 1, price: 0.01 }],
  });
  req.protocol = "https";
  req.get = () => "shop.example";
  const res = createResponse();
  const orderCalls = [];
  let stripeOptions;
  const dependencies = {
    stripeSecretKey: "sk_test_example",
    prismaClient: {
      order: {
        create: async (args) => {
          orderCalls.push({ method: "create", args });
          return { id: "order_test" };
        },
        update: async (args) => {
          orderCalls.push({ method: "update", args });
        },
      },
    },
    stripeFactory: () => ({
      checkout: {
        sessions: {
          create: async (options) => {
            stripeOptions = options;
            return {
              id: "cs_test",
              url: "https://checkout.stripe.test/session",
            };
          },
        },
      },
    }),
  };

  await publicController.createCheckoutSession(req, res, dependencies);

  assert.equal(orderCalls[0].method, "create");
  assert.equal(orderCalls[0].args.data.subtotalAmount, 9600);
  assert.equal(orderCalls[0].args.data.shippingAmount, 590);
  assert.equal(orderCalls[0].args.data.totalAmount, 10190);
  assert.equal(
    orderCalls[0].args.data.items.create[0].unitAmount,
    9600,
  );
  assert.equal(stripeOptions.line_items[0].price_data.unit_amount, 9600);
  assert.deepEqual(
    stripeOptions.shipping_address_collection.allowed_countries,
    ["DE"],
  );
  assert.equal(stripeOptions.metadata.orderId, "order_test");
  assert.equal(
    stripeOptions.shipping_options[0].shipping_rate_data.fixed_amount.amount,
    590,
  );
  assert.deepEqual(
    orderCalls[1].args.data,
    { stripeCheckoutSessionId: "cs_test" },
  );
  assert.deepEqual(res.jsonBody, {
    url: "https://checkout.stripe.test/session",
  });
});

test("checkout rejects invalid quantities before creating an order", async () => {
  const req = createRequest({
    items: [{ id: "oil-bundle-6", quantity: 0 }],
  });
  const res = createResponse();
  const dependencies = {
    stripeSecretKey: "sk_test_example",
    prismaClient: {
      order: {
        create: async () => {
          throw new Error("Order should not be created.");
        },
      },
    },
    stripeFactory: () => {
      throw new Error("Stripe should not be called.");
    },
  };

  await publicController.createCheckoutSession(req, res, dependencies);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.jsonBody, { error: "Quantità non valida." });
});
