const express = require("express");
const ensureRole = require("../../middleware/ensureRole");
const orderAdminController = require("../../controllers/orderAdminController");

const router = express.Router();
const adminOnly = ensureRole(["admin", "super"]);

router.get("/", adminOnly, orderAdminController.listOrders);
router.post("/:id/fulfillment", adminOnly, orderAdminController.updateFulfillment);
router.post("/:id/invoice", adminOnly, orderAdminController.updateInvoice);
router.post("/:id/retry-emails", adminOnly, orderAdminController.retryEmails);

module.exports = router;
