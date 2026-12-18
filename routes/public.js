const express = require("express");
const router = express.Router();
const blogController = require("../controllers/blogController");
const publicController = require("../controllers/publicController"); // Import completo per pulizia
const { apiLimiter, contactLimiter } = require("../middleware/rateLimiter");

function requireSameOrigin(req, res, next) {
  const origin = req.get("origin");
  if (!origin) {
    return next();
  }

  const isLoopback = (hostname) =>
    ["localhost", "127.0.0.1", "::1"].includes(
      hostname.replace(/^\[|\]$/g, "").toLowerCase(),
    );
  let requestOrigin = "invalid";
  let submittedOrigin = "invalid";
  try {
    const requestUrl = new URL(`${req.protocol}://${req.get("host")}`);
    const submittedUrl = origin === "null" ? null : new URL(origin);
    requestOrigin = requestUrl.origin;
    submittedOrigin = submittedUrl?.origin || "null";
    if (
      req.get("sec-fetch-site") === "same-origin" &&
      isLoopback(requestUrl.hostname) &&
      (origin === "null" ||
        (submittedUrl && isLoopback(submittedUrl.hostname)))
    ) {
      return next();
    }
    if (!submittedUrl) {
      console.warn(
        "Intestazione Origin non valida:",
        JSON.stringify({ origin: submittedOrigin, requestOrigin }),
      );
      return res.status(403).json({
        success: false,
        message: "Richiesta non autorizzata.",
      });
    }
    const matchesRequestOrigin = submittedOrigin === requestOrigin;
    const matchesLocalOrigin =
      !matchesRequestOrigin &&
      submittedUrl.port === requestUrl.port &&
      isLoopback(submittedUrl.hostname) &&
      isLoopback(requestUrl.hostname);
    const configuredUrl = process.env.APP_URL?.trim();
    const matchesConfiguredOrigin =
      configuredUrl &&
      !matchesRequestOrigin &&
      !matchesLocalOrigin &&
      submittedOrigin === new URL(configuredUrl).origin;
    if (
      !matchesRequestOrigin &&
      !matchesConfiguredOrigin &&
      !matchesLocalOrigin
    ) {
      console.warn(
        "Richiesta same-origin rifiutata:",
        JSON.stringify({ origin: submittedOrigin, requestOrigin }),
      );
      return res.status(403).json({
        success: false,
        message: "Richiesta non autorizzata.",
      });
    }
  } catch (error) {
    console.warn(
      "Intestazione Origin non valida:",
      JSON.stringify({ origin: submittedOrigin, requestOrigin }),
    );
    return res.status(403).json({
      success: false,
      message: "Richiesta non autorizzata.",
    });
  }

  next();
}

const {
  getHome,
  getAbout,
  getContact,
  getProduct,
  getBlog,
  getImpressum,
  getDatenschutz,
  getGuideLanding,
  getAgb,
  getWiderruf,
  postSubscribe,
  handleContactForm,
  createCheckoutSession, // Aggiunta
  getSuccess, // Aggiunta
} = publicController;

// --- PUBLIC ROUTES ---
router.get("/", getHome);
router.get("/olivenoel-guide", getGuideLanding);
router.get("/about", getAbout);
router.get("/product", getProduct);
router.get("/contact", getContact);
router.get("/impressum", getImpressum);
router.get("/datenschutz", getDatenschutz);
router.get("/agb", getAgb);
router.get("/widerruf", getWiderruf);

// --- FORMS & NEWSLETTER ---
router.post("/subscribe", requireSameOrigin, apiLimiter, postSubscribe);
router.get("/subscribe/confirm/:token", publicController.confirmSubscription);
router.get("/subscribe/unsubscribe/:token", publicController.unsubscribe);
router.post("/contact", requireSameOrigin, contactLimiter, handleContactForm);

// --- STRIPE CHECKOUT ---
// Questa è la rotta chiamata dal fetch nel tuo cart.js
router.post("/create-checkout-session", createCheckoutSession);

// Questa è la pagina dove Stripe reindirizza l'utente dopo il pagamento
router.get("/success", getSuccess);

// --- BLOG LOGIC ---
// SEO-friendly pagination route
router.get("/blog/page/:page", (req, res) => {
  const page = parseInt(req.params.page);
  if (isNaN(page) || page < 1) {
    return res.redirect("/blog");
  }
  req.query.page = page.toString();
  getBlog(req, res);
});

// Blog List
router.get("/blog", (req, res) => {
  getBlog(req, res);
});

// Single Blog Post by slug
router.get("/blog/:slug", (req, res, next) => {
  if (req.params.slug === "page") {
    return next();
  }
  blogController.view(req, res, next);
});

module.exports = router;
