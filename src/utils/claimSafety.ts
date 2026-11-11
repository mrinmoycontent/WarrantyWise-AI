/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { SafeRecommendedAction } from "../types/warranty.ts";

export type ProductSafetyArchetype =
  | "mobile_handheld"
  | "computing"
  | "wet_or_refrigerant_appliance"
  | "thermal_or_microwave_appliance"
  | "display_or_audio"
  | "small_motor_appliance"
  | "general";

export interface SafetyGuidanceContext {
  category?: string;
  productName?: string;
  brand?: string;
  reportedProblem?: string;
  symptoms?: string[];
  physicalDamage?: string;
  hasPolicyDocument?: boolean;
  provider?: string;
}

export interface ProductSafetySummary {
  archetype: ProductSafetyArchetype;
  categoryLabel: string;
  handlingBullet: string;
  returnBullet: string;
  defectBullet?: string;
}

export function classifyProductSafetyArchetype(
  category?: string,
  productName?: string
): ProductSafetyArchetype {
  const haystack = `${category || ""} ${productName || ""}`.toLowerCase();

  if (/\b(phone|smartphone|iphone|galaxy s|galaxy z|pixel|oneplus|mobile|tablet|ipad|smartwatch|watch|earbud|airpod|wearable|handset)\b/.test(haystack)) {
    return "mobile_handheld";
  }
  if (/\b(laptop|macbook|notebook|desktop|computer|pc|workstation|gaming console|playstation|xbox|router|modem|mouse|keyboard|ssd|monitor)\b/.test(haystack)) {
    return "computing";
  }
  if (/\b(microwave|oven|toaster|air fryer|kettle|espresso|coffee|geyser|water heater|iron|heater)\b/.test(haystack)) {
    return "thermal_or_microwave_appliance";
  }
  if (/\b(refrigerator|fridge|freezer|washing machine|washer|dryer|dishwasher|air conditioner|ac\b|hvac|water purifier)\b/.test(haystack)) {
    return "wet_or_refrigerant_appliance";
  }
  if (/\b(vacuum|blender|mixer|grinder|fan|purifier|humidifier|hair dryer|trimmer|drill|power tool)\b/.test(haystack)) {
    return "small_motor_appliance";
  }
  if (/\b(tv|television|oled|qled|bravia|projector|soundbar|speaker|headphone|audio|printer|camera)\b/.test(haystack)) {
    return "display_or_audio";
  }
  return "general";
}

/**
 * Generates product-category- and defect-appropriate safety guidance without
 * relying on a generic appliance template or absolute warranty-voiding claims.
 */
export function buildProductSafetySummary(ctx: SafetyGuidanceContext): ProductSafetySummary {
  const archetype = classifyProductSafetyArchetype(ctx.category, ctx.productName);
  const issueText = `${ctx.reportedProblem || ""} ${(ctx.symptoms || []).join(" ")} ${ctx.physicalDamage || ""}`.toLowerCase();

  const hasBatteryThermalRisk = /\b(swell|bulg|overheat|hot|burn|smoke|spark|battery|charging|charge port|short circuit|flame)\b/.test(issueText);
  const hasLeakRisk = /\b(leak|water|moisture|frost|ice|drain|condensation)\b/.test(issueText);
  const hasDisplayOrGlassRisk = /\b(crack|shatter|screen|flicker|line|display|dead pixel|green line|touch)\b/.test(issueText);
  const hasPowerRisk = /\b(won't turn on|no power|trip|breaker|shock|buzz|spark|power supply)\b/.test(issueText);

  let categoryLabel = "General Product Safety";
  let handlingBullet =
    "Follow the manufacturer's user manual and avoid invasive internal disassembly before service review; document visible serial numbers and symptoms with clear photos or video.";

  switch (archetype) {
    case "mobile_handheld":
      categoryLabel = "Mobile Device & Battery Precautions";
      handlingBullet = hasBatteryThermalRisk
        ? "If the device is unusually hot, swollen, or emitting odor, stop charging immediately, power it off if safe, and place it on a non-flammable surface away from heat; never puncture or press on a lithium battery or pry open sealed housing."
        : "Back up personal data, record the IMEI/serial number and external condition before service, and avoid prying open adhesive screens or sealed frames so the device remains intact for provider inspection.";
      break;
    case "computing":
      categoryLabel = "Computing & Electronics Precautions";
      handlingBullet = hasBatteryThermalRisk
        ? "Disconnect the AC charger, power down the computer if hot or battery-swollen, and avoid opening sealed battery modules; preserve data via encrypted backup before authorized service intake."
        : "Back up your data and note system serial numbers and error logs; avoid breaking tamper-sensitive internal seals or probing power-delivery circuits—use provider-approved diagnostics first.";
      break;
    case "thermal_or_microwave_appliance":
      categoryLabel = "Heating & Kitchen Appliance Precautions";
      handlingBullet =
        "Unplug from the mains outlet and allow pressurized boilers, steam wands, or heating elements to cool completely before clearing external trays or vents; never open microwave shielding or touch internal high-voltage capacitors.";
      break;
    case "wet_or_refrigerant_appliance":
      categoryLabel = "Major Home Appliance Precautions";
      handlingBullet =
        "Switch off the appliance at the wall isolator/breaker, shut off water supply valves if leaking, and never cut or open sealed refrigerant lines, pressurized components, or mains electrical panels.";
      break;
    case "small_motor_appliance":
      categoryLabel = "Motorized Appliance & Tool Precautions";
      handlingBullet =
        "Disconnect the power cord or remove removable battery packs before checking external intake vents, filters, or blades for obstructions; avoid opening sealed motor housings.";
      break;
    case "display_or_audio":
      categoryLabel = "Display & Audio Equipment Precautions";
      handlingBullet =
        "Switch off and unplug from AC mains if electrical hum, flicker, or burning odor occurs; never open rear television/display panels or apply harsh solvents to coated screens.";
      break;
  }

  let defectBullet: string | undefined;
  if (hasBatteryThermalRisk && archetype !== "mobile_handheld" && archetype !== "computing") {
    defectBullet =
      "Thermal/Power Hazard Reported: Disconnect power immediately if overheating, smoke, or sparks occur, and report this safety symptom prominently to support.";
  } else if (hasLeakRisk) {
    defectBullet =
      "Liquid/Leak Precaution: Keep pooled water away from wall sockets and unplug only if dry and safe at the breaker.";
  } else if (hasPowerRisk && archetype !== "mobile_handheld") {
    defectBullet =
      "Electrical Fault Precaution: Avoid repeatedly cycling a tripping circuit breaker or using damaged power cords.";
  } else if (hasDisplayOrGlassRisk && archetype === "mobile_handheld") {
    defectBullet =
      "Display Inspection Precaution: Capture well-lit photos of the display from multiple angles showing any absence of external impact cracks.";
  }

  const returnBullet =
    "Obtain official provider-approved diagnostic steps and written return, drop-off, or collection instructions (such as an RMA/case number) before shipping or handing over the product.";

  return {
    archetype,
    categoryLabel,
    handlingBullet,
    returnBullet,
    defectBullet,
  };
}

/**
 * Replaces any absolute "unauthorized repairs void warranty" claims with accurate,
 * non-absolute provider-procedure guidance, and builds dynamic safety actions.
 */
export function buildProductSpecificRecommendedActions(
  ctx: SafetyGuidanceContext,
  modelActions?: SafeRecommendedAction[]
): SafeRecommendedAction[] {
  const safety = buildProductSafetySummary(ctx);
  const actions: SafeRecommendedAction[] = [];

  const cleanPrecaution = (text?: string): string => {
    const t = String(text || "").trim();
    if (!t) return safety.handlingBullet;
    // Strip absolute legal generalizations claiming every unauthorized repair automatically voids coverage
    return t
      .replace(/\bunauthorized repairs?\s+(?:always|automatically)?\s*void(?:s)?\s+(?:the\s+|manufacturer\s+|your\s+)?warrant(?:y|ies)\b/gi, "follow provider-approved service procedures so coverage eligibility is not disputed")
      .replace(/\bvoid(?:s|ing)?\s+(?:the\s+|manufacturer\s+|your\s+)?warrant(?:y|ies)\b/gi, "could lead to disputed coverage under policy terms");
  };

  const step1Desc =
    ctx.hasPolicyDocument
      ? "Confirm the model, serial number, purchase date, and relevant written policy terms, and take clear photos/videos showing the defect and overall external condition."
      : "Confirm the model, serial number, purchase date, and proof of purchase, and take clear photos/videos showing the defect and overall external condition before handling.";

  actions.push({
    step: 1,
    title: "Verify identifiers & document condition safely",
    description: step1Desc,
    urgency: "immediate",
    safety_precaution: safety.defectBullet || safety.handlingBullet,
    rma_dependent: false,
  });

  if (ctx.hasPolicyDocument) {
    actions.push({
      step: 2,
      title: `Follow ${ctx.provider ? `${ctx.provider} ` : "provider-"}approved support & diagnostic steps`,
      description:
        "Contact official support through verified channels in your warranty document or manufacturer site, citing your serial number and defect timeline.",
      urgency: "standard",
      safety_precaution: safety.handlingBullet,
      rma_dependent: false,
    });
  } else {
    actions.push({
      step: 2,
      title: `Request official written warranty terms & approved diagnostic options`,
      description: `Contact ${ctx.provider || "the manufacturer or seller"}'s official support channel to obtain the written warranty policy for this exact model and region and confirm approved inspection options.`,
      urgency: "standard",
      safety_precaution: safety.handlingBullet,
      rma_dependent: false,
    });
  }

  // Include at most 1 helpful, sanitized product-specific model action if distinct from step 1/2/dispatch
  if (Array.isArray(modelActions)) {
    for (const candidate of modelActions) {
      if (!candidate?.title || !candidate?.description) continue;
      const lower = `${candidate.title} ${candidate.description}`.toLowerCase();
      if (/\bappliance casing|high-voltage capacitor|open appliance\b/.test(lower) && safety.archetype !== "wet_or_refrigerant_appliance" && safety.archetype !== "thermal_or_microwave_appliance") {
        continue;
      }
      if (/\brma\b|return|ship|dispatch|collection instruction/.test(lower)) continue;
      if (/\breview.*purchase|saved product|written warranty terms\b/.test(lower)) continue;
      actions.push({
        step: actions.length + 1,
        title: candidate.title.trim(),
        description: cleanPrecaution(candidate.description),
        urgency: candidate.urgency || "standard",
        safety_precaution: candidate.safety_precaution
          ? cleanPrecaution(candidate.safety_precaution)
          : safety.handlingBullet,
        rma_dependent: Boolean(candidate.rma_dependent),
      });
      break;
    }
  }

  actions.push({
    step: actions.length + 1,
    title: "Await written return, drop-off, or collection instructions",
    description:
      "Ask the provider for written inspection, collection, drop-off, or RMA instructions before dispatching the product or authorizing chargeable third-party work.",
    urgency: "standard",
    safety_precaution: safety.returnBullet,
    rma_dependent: true,
  });

  return actions.map((item, idx) => ({ ...item, step: idx + 1 }));
}
