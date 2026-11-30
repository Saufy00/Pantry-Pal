export type ItemStatus = "in_stock" | "low" | "out";

const STATUS_ORDER: ItemStatus[] = ["in_stock", "low", "out"];

const STATUS_LABELS: Record<ItemStatus, string> = {
  in_stock: "In Stock",
  low: "Low",
  out: "Out",
};

const STATUS_CLASSES: Record<ItemStatus, string> = {
  in_stock: "bg-success-subtle text-success border-success-border",
  low: "bg-warning-subtle text-warning border-warning-border",
  out: "bg-danger-subtle text-danger border-danger-border",
};

export function getStatusLabel(status: ItemStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function getStatusClasses(status: ItemStatus): string {
  return STATUS_CLASSES[status] ?? "";
}

/**
 * Cycles to the next status in order: in_stock → low → out → in_stock
 */
export function cycleStatus(current: ItemStatus): ItemStatus {
  const idx = STATUS_ORDER.indexOf(current);
  return STATUS_ORDER[(idx + 1) % STATUS_ORDER.length];
}
