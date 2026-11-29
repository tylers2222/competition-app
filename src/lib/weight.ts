/**
 * Screen 5's weight. SPEC: 30.0 to 250.0 kg in steps of 0.1, stored in kg
 * with one decimal, with a kg/lb switch over it.
 *
 * S5-4 says switching the unit five times each way must not change the
 * weight. That holds here by construction rather than by rounding carefully:
 * kilograms are the only stored value and pounds are derived for display, so
 * switching reads the same number back. Only dragging the ruler writes.
 */

const LB_PER_KG = 2.20462;

export const MIN_KG = 30;
export const MAX_KG = 250;
export const STEP = 0.1;

/** The default the ruler opens on (S5-2). */
export const DEFAULT_KG = 70;

/** Avoids the 0.1 + 0.2 problem; every weight is a whole number of tenths. */
function toTenths(value: number): number {
  return Math.round(value * 10) / 10;
}

export function kgToLb(kg: number): number {
  return toTenths(kg * LB_PER_KG);
}

export function lbToKg(lb: number): number {
  return toTenths(lb / LB_PER_KG);
}

export function clampKg(kg: number): number {
  return toTenths(Math.min(MAX_KG, Math.max(MIN_KG, kg)));
}

/** S5-3: the same range expressed in the unit on screen. */
export function rangeFor(unit: 'kg' | 'lb'): { min: number; max: number } {
  return unit === 'kg'
    ? { min: MIN_KG, max: MAX_KG }
    : { min: kgToLb(MIN_KG), max: kgToLb(MAX_KG) };
}

/** The stored kilograms shown in the unit the person picked. */
export function displayValue(kg: number, unit: 'kg' | 'lb'): number {
  return unit === 'kg' ? toTenths(kg) : kgToLb(kg);
}

/** A value the person dragged to, in the unit on screen, back to kilograms. */
export function fromDisplayValue(value: number, unit: 'kg' | 'lb'): number {
  return clampKg(unit === 'kg' ? value : lbToKg(value));
}

/**
 * The weight the person last set, in the unit they set it in.
 *
 * S5-3: in lb the ruler moves in tenths of a pound, and 0.1 lb is 0.045 kg,
 * so a value converted to kg and back is not the value the finger is on. The
 * number on screen has to be the one they dragged to. So the unit travels
 * with the value, every other number is derived from this pair, and nothing
 * derived is ever written back into it.
 *
 * That is also what keeps S5-4 true: switching the unit does not write, so
 * switching five times each way derives from the same pair five times.
 */
export type ChosenWeight = {
  unit: 'kg' | 'lb';
  value: number;
};

/** The chosen weight in the unit now on screen. */
export function shownValue(chosen: ChosenWeight, unit: 'kg' | 'lb'): number {
  return chosen.unit === unit ? chosen.value : displayValue(toKg(chosen), unit);
}

/** The kilograms to store, which is the only form the server keeps. */
export function toKg(chosen: ChosenWeight): number {
  return fromDisplayValue(chosen.value, chosen.unit);
}

/** Always one decimal, so "70" never shows where "70.0" belongs. */
export function formatWeight(value: number): string {
  return value.toFixed(1);
}

export type WeightProblem = 'not-a-number' | 'below-min' | 'above-max';

/**
 * S5-3: the value cannot go below 30.0 kg or above 250.0 kg. The ruler
 * cannot produce an out-of-range value, so this guards the other ways one
 * arrives: a restored answer from an older build, or a junk value.
 *
 * Every value is either accepted or given one reason.
 */
export function validateWeightKg(
  kg: number,
): { ok: true; kg: number } | { ok: false; problem: WeightProblem } {
  if (!Number.isFinite(kg)) {
    return { ok: false, problem: 'not-a-number' };
  }

  const tenths = toTenths(kg);

  if (tenths < MIN_KG) return { ok: false, problem: 'below-min' };

  if (tenths > MAX_KG) return { ok: false, problem: 'above-max' };

  return { ok: true, kg: tenths };
}

/**
 * S5-2: kg where the phone's region is metric, lb otherwise. These three are
 * the countries that have not adopted the metric system. The United Kingdom
 * is metric and so gets kg, although people there often say their weight in
 * stones; the spec offers only kg and lb, and asks for the region's system.
 */
const POUND_REGIONS = new Set(['US', 'LR', 'MM']);

export function defaultUnitForRegion(regionCode: string | null | undefined): 'kg' | 'lb' {
  return POUND_REGIONS.has((regionCode ?? '').toUpperCase()) ? 'lb' : 'kg';
}
