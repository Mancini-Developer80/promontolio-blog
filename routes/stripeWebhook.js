const express = require("express");
const {
  createStripeWebhookHandler,
} = require("../controllers/stripeWebhookController");

const router = express.Router();

router.post("/webhook", createStripeWebhookHandler());

module.exports = router;
