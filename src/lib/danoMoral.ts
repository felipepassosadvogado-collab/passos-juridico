// Regra do escritório para o pedido de danos morais na inicial de consignado:
// R$ 10.000,00 com um contrato impugnado; cada contrato a mais soma R$ 5.000,00 (2 → 15 mil, 3 → 20 mil…).
export const MORAL_PRIMEIRO = 10000, MORAL_POR_CONTRATO = 5000;
export const danoMoralPorContratos = (n: number) => (n <= 0 ? MORAL_PRIMEIRO : MORAL_PRIMEIRO + MORAL_POR_CONTRATO * (n - 1));
export const explicaDanoMoral = (n: number) => n <= 1 ? "R$ 10.000,00 para um contrato impugnado"
  : `R$ 10.000,00 pelo primeiro contrato + R$ 5.000,00 por contrato a mais (${n} contratos)`;
