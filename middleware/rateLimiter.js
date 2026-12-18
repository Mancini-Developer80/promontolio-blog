const rateLimit = require("express-rate-limit");

// Limitatore generale per proteggere le risorse del server
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minuti
  max: process.env.NODE_ENV === "production" ? 100 : 1000,
  message: {
    error: "Troppe richieste da questo IP. Riprova più tardi.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // Non limitiamo il traffico locale in fase di sviluppo (Frankfurt dev)
    return (
      process.env.NODE_ENV !== "production" &&
      (req.ip === "127.0.0.1" ||
        req.ip === "::1" ||
        req.ip === "::ffff:127.0.0.1")
    );
  },
});

// Blindaggio per il Login (Cruciale per l'area Admin)
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minuti
  max: process.env.NODE_ENV === "production" ? 5 : 30,
  skipSuccessfulRequests: true, // Se azzecchi la password, il counter non sale
  message: {
    error: "Troppi tentativi di accesso. Riprova tra 15 minuti.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Protezione Form Newsletter / Lead Magnet (Hook Guide PDF)
const apiLimiter = rateLimit({
  windowMs: 30 * 60 * 1000, // 30 minuti
  max: 5, // Evita invii ripetuti e abuso del servizio SMTP
  message: {
    error:
      "Hai effettuato troppe richieste per il download della guida. Riprova più tardi.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === "production" ? 5 : 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Troppe richieste. Riprova più tardi.",
  },
});

const downloadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: "Troppe richieste di download. Riprova più tardi.",
  skip: (req) => req.method === "HEAD",
});

module.exports = {
  generalLimiter,
  loginLimiter,
  apiLimiter,
  contactLimiter,
  downloadLimiter,
};
