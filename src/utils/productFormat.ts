/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Formats product display labels cleanly without duplicating a leading brand name
 * (e.g., brand="Samsung", name="Samsung Galaxy S24" -> "Samsung Galaxy S24").
 */
export function formatProductDisplayName(brand?: string | null, name?: string | null): string {
  const cleanName = (name || "").trim();
  const cleanBrand = (brand || "").trim();

  if (!cleanName) return cleanBrand || "Product";
  if (!cleanBrand) return cleanName;

  const lowerName = cleanName.toLowerCase();
  const lowerBrand = cleanBrand.toLowerCase();

  if (
    lowerName === lowerBrand ||
    lowerName.startsWith(`${lowerBrand} `) ||
    lowerName.startsWith(`${lowerBrand}-`) ||
    lowerName.startsWith(`${lowerBrand}/`)
  ) {
    return cleanName;
  }

  return `${cleanBrand} ${cleanName}`;
}
