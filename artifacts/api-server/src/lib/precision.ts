function expandScientific(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError("Decimal value must be finite");
  const raw = String(value);
  if (!/[eE]/.test(raw)) return raw;
  return value.toFixed(18).replace(/0+$/, "").replace(/\.$/, "");
}

function decimalPlaces(value: string): number {
  const point = value.indexOf(".");
  return point === -1 ? 0 : value.length - point - 1;
}

function integerAtScale(value: string, scale: number): bigint {
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [whole = "0", fraction = ""] = unsigned.split(".");
  const digits = `${whole || "0"}${fraction.padEnd(scale, "0").slice(0, scale)}`;
  const parsed = BigInt(digits || "0");
  return negative ? -parsed : parsed;
}

function formatAtScale(value: bigint, scale: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(scale + 1, "0");
  if (scale === 0) return `${negative ? "-" : ""}${digits}`;
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale).replace(/0+$/, "");
  const raw = fraction ? `${whole}.${fraction}` : whole;
  return `${negative ? "-" : ""}${raw}`;
}

export function quantizeDecimal(
  value: number | string,
  increment: string,
  mode: "down" | "nearest" = "down",
): string {
  const valueString = typeof value === "number" ? expandScientific(value) : value;
  const scale = Math.max(decimalPlaces(valueString), decimalPlaces(increment));
  const valueInt = integerAtScale(valueString, scale);
  const incrementInt = integerAtScale(increment, scale);
  if (incrementInt <= 0n) throw new RangeError("Increment must be positive");
  const remainder = valueInt % incrementInt;
  let result = valueInt - remainder;
  if (mode === "nearest" && remainder * 2n >= incrementInt) result += incrementInt;
  return formatAtScale(result, scale);
}

export function decimalCompare(left: string, right: string): number {
  const scale = Math.max(decimalPlaces(left), decimalPlaces(right));
  const leftInt = integerAtScale(left, scale);
  const rightInt = integerAtScale(right, scale);
  return leftInt < rightInt ? -1 : leftInt > rightInt ? 1 : 0;
}
