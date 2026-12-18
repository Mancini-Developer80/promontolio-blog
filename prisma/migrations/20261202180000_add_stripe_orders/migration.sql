CREATE TYPE "OrderStatus" AS ENUM (
  'PENDING_PAYMENT',
  'PAID',
  'PAYMENT_FAILED',
  'EXPIRED',
  'CHECKOUT_FAILED',
  'PARTIALLY_REFUNDED',
  'REFUNDED'
);

CREATE TYPE "FulfillmentStatus" AS ENUM (
  'UNFULFILLED',
  'PROCESSING',
  'SHIPPED',
  'DELIVERED'
);

CREATE TYPE "OrderEmailStatus" AS ENUM (
  'PENDING',
  'SENDING',
  'SENT',
  'FAILED'
);

CREATE TABLE "Order" (
  "id" TEXT NOT NULL,
  "stripeCheckoutSessionId" TEXT,
  "stripePaymentIntentId" TEXT,
  "status" "OrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
  "fulfillmentStatus" "FulfillmentStatus" NOT NULL DEFAULT 'UNFULFILLED',
  "currency" VARCHAR(3) NOT NULL DEFAULT 'eur',
  "subtotalAmount" INTEGER NOT NULL,
  "shippingAmount" INTEGER NOT NULL,
  "totalAmount" INTEGER NOT NULL,
  "refundedAmount" INTEGER NOT NULL DEFAULT 0,
  "customerEmail" VARCHAR(254),
  "customerName" VARCHAR(200),
  "shippingName" VARCHAR(200),
  "shippingLine1" VARCHAR(255),
  "shippingLine2" VARCHAR(255),
  "shippingCity" VARCHAR(120),
  "shippingPostalCode" VARCHAR(20),
  "shippingState" VARCHAR(120),
  "shippingCountry" VARCHAR(2),
  "trackingNumber" VARCHAR(100),
  "trackingUrl" VARCHAR(2048),
  "invoiceReference" VARCHAR(100),
  "invoiceIssuedAt" TIMESTAMP(3),
  "invoiceSentAt" TIMESTAMP(3),
  "customerEmailStatus" "OrderEmailStatus" NOT NULL DEFAULT 'PENDING',
  "customerEmailAttemptedAt" TIMESTAMP(3),
  "customerEmailSentAt" TIMESTAMP(3),
  "customerEmailError" VARCHAR(500),
  "internalEmailStatus" "OrderEmailStatus" NOT NULL DEFAULT 'PENDING',
  "internalEmailAttemptedAt" TIMESTAMP(3),
  "internalEmailSentAt" TIMESTAMP(3),
  "internalEmailError" VARCHAR(500),
  "locale" VARCHAR(5) NOT NULL DEFAULT 'de',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrderItem" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "productId" VARCHAR(80) NOT NULL,
  "productName" VARCHAR(255) NOT NULL,
  "unitAmount" INTEGER NOT NULL,
  "quantity" INTEGER NOT NULL,
  "lineTotal" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StripeWebhookEvent" (
  "id" VARCHAR(255) NOT NULL,
  "type" VARCHAR(100) NOT NULL,
  "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StripeWebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Order_stripeCheckoutSessionId_key"
  ON "Order"("stripeCheckoutSessionId");
CREATE UNIQUE INDEX "Order_stripePaymentIntentId_key"
  ON "Order"("stripePaymentIntentId");
CREATE INDEX "Order_status_createdAt_idx"
  ON "Order"("status", "createdAt");
CREATE INDEX "Order_fulfillmentStatus_createdAt_idx"
  ON "Order"("fulfillmentStatus", "createdAt");
CREATE INDEX "OrderItem_orderId_idx"
  ON "OrderItem"("orderId");

ALTER TABLE "OrderItem"
  ADD CONSTRAINT "OrderItem_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
