/**
 * Comisión estimada de IOL por cada punta de una orden en BCBA (compra o venta de bonos y letras).
 * `validate_order` no devuelve comisiones (pide DDJJ antes de dar costos), así que usamos la tarifa
 * que IOL cobró en órdenes reales del simulador el 12/12/2026 (`get_order_status`): compra AL30
 * #24550, 3.498,94 / 699.788,74 = 0,5%; compra AL30D #24646, US$4,49 / US$898,30 = 0,5%.
 *
 * Es el fallback: `loadFeeRate` (`fee-rate.ts`) usa la comisión que IOL cobró en las últimas órdenes
 * ejecutadas de la cuenta, y solo si no hay muestra (o IOL falla) queda esta tasa fija.
 *
 * La usan MEP (dos puntas) y LECAP (una: se tiene al vencimiento), así ninguna queda adelante
 * por no cobrar comisión. La caución no la usa: `validate_caucion` tampoco informa comisiones.
 */
export const ORDER_FEE_RATE = 0.005;

/**
 * Orden por monto: la comisión sale del mismo monto, así que se invierte `amount / (1 + rate)`.
 */
export function splitOrderFee(amount: number, rate = ORDER_FEE_RATE): { invested: number; fee: number } {
  const invested = amount / (1 + rate);
  return { invested, fee: amount - invested };
}
