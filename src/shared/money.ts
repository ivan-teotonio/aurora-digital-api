export interface PricedItem {
  unitPriceInCents: number;
  quantity: number;
}

export function centsToAmount(cents: number): number {
  return cents / 100;
}

export function calculateTotal(items: readonly PricedItem[]): number {
  return items.reduce(
    (total, item) => total + item.unitPriceInCents * item.quantity,
    0,
  );
}
