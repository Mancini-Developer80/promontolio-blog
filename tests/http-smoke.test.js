process.env.NODE_ENV = "test";

const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../app");
const prisma = require("../db");

test.after(async () => {
  await prisma.$disconnect();
});

test("public pages render successfully", async () => {
  for (const route of ["/", "/about", "/product", "/contact", "/blog"]) {
    const response = await request(app).get(route);

    assert.equal(response.status, 200, `${route} should return 200`);
    assert.match(response.headers["content-type"], /html/);
  }
});

test("guide landing page renders the preview for the selected language", async () => {
  for (const [locale, fileName] of [
    ["it", "AnteprimaGuida_IT.png"],
    ["de", "AnteprimaGuida_DE.png"],
  ]) {
    const response = await request(app).get(
      `/olivenoel-guide?lang=${locale}`,
    );

    assert.equal(response.status, 200);
    assert.match(response.text, new RegExp(`/image/${fileName}`));
    assert.match(
      response.text,
      /name="consent"[\s\S]*?value="true"/,
    );
  }
});

test("guide PDF download URLs are served", async () => {
  for (const fileName of [
    "promontolio-guida-olio-evo-gargano-it.pdf",
    "promontolio-olivenoel-guide-gargano-de.pdf",
  ]) {
    const response = await request(app).head(`/download/${fileName}`);

    assert.equal(response.status, 200);
    assert.match(response.headers["content-type"], /application\/pdf/);
    assert.ok(Number(response.headers["content-length"]) > 0);
  }
});

test("subscribe accepts the request and configured origins behind a proxy", async () => {
  const previousAppUrl = process.env.APP_URL;
  const previousTrustProxy = app.get("trust proxy");
  process.env.APP_URL = "http://localhost:3000";

  try {
    const sameOriginResponse = await request(app)
      .post("/subscribe")
      .set("Host", "localhost:3000")
      .set("Origin", "http://localhost:3000")
      .set("X-Forwarded-Proto", "https")
      .type("form")
      .send({
        email: "invalid",
        source: "landing_page_guide",
        consent: "true",
      });

    assert.equal(sameOriginResponse.status, 400);
    assert.doesNotMatch(sameOriginResponse.text, /Richiesta non autorizzata/);

    process.env.APP_URL = "promontolio.com";
    const sameOriginWithInvalidAppUrlResponse = await request(app)
      .post("/subscribe")
      .set("Host", "localhost:3000")
      .set("Origin", "http://localhost:3000")
      .type("form")
      .send({
        email: "invalid",
        source: "landing_page_guide",
        consent: "true",
      });

    assert.equal(sameOriginWithInvalidAppUrlResponse.status, 400);
    assert.doesNotMatch(
      sameOriginWithInvalidAppUrlResponse.text,
      /Richiesta non autorizzata/,
    );

    const sameOriginFetchMetadataResponse = await request(app)
      .post("/subscribe")
      .set("Host", "localhost:3000")
      .set("Origin", "null")
      .set("Sec-Fetch-Site", "same-origin")
      .type("form")
      .send({
        email: "invalid",
        source: "landing_page_guide",
        consent: "true",
      });

    assert.equal(sameOriginFetchMetadataResponse.status, 400);
    assert.doesNotMatch(
      sameOriginFetchMetadataResponse.text,
      /Richiesta non autorizzata/,
    );

    const loopbackAliasResponse = await request(app)
      .post("/subscribe")
      .set("Host", "127.0.0.1:3000")
      .set("Origin", "http://localhost:3000")
      .type("form")
      .send({
        email: "invalid",
        source: "landing_page_guide",
        consent: "true",
      });

    assert.equal(loopbackAliasResponse.status, 400);
    assert.doesNotMatch(loopbackAliasResponse.text, /Richiesta non autorizzata/);

    app.set("trust proxy", 1);
    const localOriginBehindProxyResponse = await request(app)
      .post("/subscribe")
      .set("Host", "localhost:3000")
      .set("Origin", "http://localhost:3000")
      .set("X-Forwarded-Proto", "https")
      .type("form")
      .send({
        email: "invalid",
        source: "landing_page_guide",
        consent: "true",
      });

    assert.equal(localOriginBehindProxyResponse.status, 400);
    assert.doesNotMatch(
      localOriginBehindProxyResponse.text,
      /Richiesta non autorizzata/,
    );

    process.env.APP_URL = "https://promontolio.com";
    const crossOriginResponse = await request(app)
      .post("/subscribe")
      .set("Host", "localhost:3000")
      .set("Origin", "https://example.invalid")
      .set("Sec-Fetch-Site", "same-origin")
      .type("form")
      .send({
        email: "invalid",
        source: "landing_page_guide",
        consent: "true",
      });

    assert.equal(crossOriginResponse.status, 403);
    assert.match(crossOriginResponse.text, /Richiesta non autorizzata/);
  } finally {
    if (previousAppUrl === undefined) {
      delete process.env.APP_URL;
    } else {
      process.env.APP_URL = previousAppUrl;
    }
    app.set("trust proxy", previousTrustProxy);
  }
});

test("unknown public route returns the custom 404 page", async () => {
  const response = await request(app).get("/does-not-exist");

  assert.equal(response.status, 404);
  assert.match(response.text, /404|non trovata|nicht gefunden/i);
});

test("admin routes redirect unauthenticated visitors to login", async () => {
  for (const route of ["/admin/dashboard", "/admin/orders"]) {
    const response = await request(app).get(route);

    assert.equal(response.status, 302);
    assert.equal(response.headers.location, "/auth/login");
  }
});
