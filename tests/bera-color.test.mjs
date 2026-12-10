import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Run with Node 24+: node --test tests/bera-color.test.mjs.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.includes("/src/lib/") && /^\.\/\w+$/.test(specifier)) {
      return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  },
});
const { COINS } = await import("../src/lib/coins.ts");
const { compareGuess } = await import("../src/lib/compare.ts");
const coin = ticker => COINS.find(entry => entry.ticker === ticker);

test("BERA is Brown, not an exact match for a red logo", () => {
  const bera = coin("BERA");
  assert.equal(bera.primaryColor, "Brown");
  assert.equal(compareGuess(bera, bera, {}).color, "green");
  assert.equal(compareGuess(coin("AVAX"), bera, {}).color, "red");
});

test("Brown and Orange are adjacent in both directions", () => {
  const bera = coin("BERA");
  const btc = coin("BTC");
  assert.equal(compareGuess(btc, bera, {}).color, "yellow");
  assert.equal(compareGuess(bera, btc, {}).color, "yellow");
});
