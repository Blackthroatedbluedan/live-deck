/** Infer decimal places from authored chart data (YAML / JSON literals). */
export function decimalPlacesFromValues(values: number[]): number {
  let max = 0;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    const parts = String(v).split(".");
    if (parts.length > 1) max = Math.max(max, parts[1]!.replace(/0+$/, "").length);
  }
  return Math.min(max, 4);
}

export function formatNumberFromValues(n: number, values: number[]): string {
  const dp = decimalPlacesFromValues(values);
  if (dp === 0) return String(Math.round(n));
  const rounded = Number(n.toFixed(dp));
  return rounded.toFixed(dp);
}