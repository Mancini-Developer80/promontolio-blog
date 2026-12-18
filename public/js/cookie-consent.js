(() => {
  const CONSENT_STORAGE_KEY = "promontolio_cookie_consent";
  const consentBanner = document.getElementById("cookie-consent");
  const settingsButton = document.querySelector("[data-cookie-settings]");
  const measurementId = document
    .querySelector('meta[name="google-analytics-id"]')
    ?.getAttribute("content")
    ?.trim();

  if (!consentBanner) return;

  const updateConsent = (analyticsGranted) => {
    if (typeof window.gtag !== "function") return;

    const state = analyticsGranted ? "granted" : "denied";
    window.gtag("consent", "update", {
      ad_storage: state,
      analytics_storage: state,
      ad_user_data: state,
      ad_personalization: state,
    });
  };

  const clearAnalyticsCookies = () => {
    document.cookie.split(";").forEach((cookie) => {
      const name = cookie.split("=")[0].trim();
      if (!name || (!name.startsWith("_ga") && name !== "_gid" && name !== "_gat")) {
        return;
      }
      document.cookie = `${name}=; Max-Age=0; path=/`;
    });
  };

  const loadAnalytics = () => {
    if (
      !measurementId ||
      !/^G-[A-Z0-9]+$/i.test(measurementId) ||
      document.querySelector('script[data-google-analytics="true"]')
    ) {
      return;
    }

    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    script.dataset.googleAnalytics = "true";
    document.head.appendChild(script);

    window.gtag("js", new Date());
    window.gtag("config", measurementId, { anonymize_ip: true });
  };

  const saveConsent = (analyticsGranted) => {
    try {
      window.localStorage.setItem(
        CONSENT_STORAGE_KEY,
        analyticsGranted ? "accepted" : "necessary",
      );
    } catch (error) {
      console.warn("Cookie consent could not be stored.", error);
    }

    updateConsent(analyticsGranted);
    if (analyticsGranted) {
      loadAnalytics();
    } else {
      clearAnalyticsCookies();
    }
    consentBanner.hidden = true;
  };

  const openSettings = () => {
    consentBanner.hidden = false;
  };

  consentBanner
    .querySelector("[data-cookie-necessary]")
    ?.addEventListener("click", () => saveConsent(false));
  consentBanner
    .querySelector("[data-cookie-accept]")
    ?.addEventListener("click", () => saveConsent(true));
  settingsButton?.addEventListener("click", openSettings);

  let storedConsent = null;
  try {
    storedConsent = window.localStorage.getItem(CONSENT_STORAGE_KEY);
  } catch (error) {
    console.warn("Cookie consent could not be read.", error);
  }

  if (storedConsent === "accepted") {
    updateConsent(true);
    loadAnalytics();
  } else if (storedConsent === "necessary") {
    updateConsent(false);
    clearAnalyticsCookies();
  } else {
    consentBanner.hidden = false;
  }
})();
