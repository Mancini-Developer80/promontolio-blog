const SUPPORTED_COUNTRIES = ["DE", "IT", "AT", "CH"];
const COUNTRY_NAMES = {
  de: { DE: "Deutschland", IT: "Italien", AT: "Österreich", CH: "Schweiz" },
  it: { DE: "Germania", IT: "Italia", AT: "Austria", CH: "Svizzera" },
};

function getAllowedShippingCountries(
  value = process.env.STRIPE_ALLOWED_SHIPPING_COUNTRIES,
) {
  const configuredCountries = value?.trim() || "DE";
  const countries = configuredCountries
    .split(",")
    .map((country) => country.trim().toUpperCase());

  if (
    countries.some(
      (country) =>
        !SUPPORTED_COUNTRIES.includes(country) ||
        countries.filter((candidate) => candidate === country).length > 1,
    )
  ) {
    throw new Error(
      "STRIPE_ALLOWED_SHIPPING_COUNTRIES must contain unique supported country codes.",
    );
  }

  return countries;
}

function getShippingCountryNotice(locale, countries) {
  const names = countries.map(
    (country) => COUNTRY_NAMES[locale]?.[country] || COUNTRY_NAMES.de[country],
  );
  const language = locale === "it" ? "it" : "de";

  if (names.length === 1 && countries[0] === "DE") {
    return language === "it"
      ? "Al momento spediamo solo in Germania."
      : "Wir versenden derzeit nur innerhalb Deutschlands.";
  }

  const lastSeparator = language === "it" ? " e " : " und ";
  const countryList =
    names.length < 2
      ? names[0]
      : `${names.slice(0, -1).join(", ")}${lastSeparator}${names.at(-1)}`;

  return language === "it"
    ? `Al momento spediamo solo nei seguenti paesi: ${countryList}.`
    : `Derzeit versenden wir nur in folgende Länder: ${countryList}.`;
}

module.exports = { getAllowedShippingCountries, getShippingCountryNotice };
