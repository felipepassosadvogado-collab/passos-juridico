import { expect, it } from "vitest";
import { danoMoralPorContratos } from "./danoMoral";
it("10 mil com um contrato, +5 mil por contrato a mais", () => {
  expect([0, 1, 2, 3, 4].map(danoMoralPorContratos)).toEqual([10000, 10000, 15000, 20000, 25000]);
});
