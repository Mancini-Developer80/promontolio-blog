const test = require("node:test");
const assert = require("node:assert/strict");

const {
  getAllowedShippingCountries,
  getShippingCountryNotice,
} = require("../config/shipping");

test("shipping countries default to Germany", () => {
  const countries = getAllowedShippingCountries(undefined);

  assert.deepEqual(countries, ["DE"]);
  assert.equal(
    getShippingCountryNotice("de", countries),
    "Wir versenden derzeit nur innerhalb Deutschlands.",
  );
  assert.equal(
    getShippingCountryNotice("it", countries),
    "Al momento spediamo solo in Germania.",
  );
});

test("shipping countries accept a normalized configured allowlist", () => {
  assert.deepEqual(
    getAllowedShippingCountries(" de, it "),
    ["DE", "IT"],
  );
});

test("shipping country configuration rejects unsupported and duplicate codes", () => {
  assert.throws(() => getAllowedShippingCountries("DE,US"));
  assert.throws(() => getAllowedShippingCountries("DE,de"));
});
