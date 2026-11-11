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

  if (
    /\b(phone|smartphone|mobile\s*phone|cell\s*phone|handset|iphone|galaxy(?:\s*[a-z]*\d+|\s+fold|\s+flip|\s+note)?|pixel(?:\s*\d+[a-z]*)?|oneplus|xiaomi|redmi|poco|vivo|oppo|realme|nothing\s*phone|motorola|moto\s*[a-z0-9]+|tablet|ipad|smartwatch|watch|wearable|earbud|airpod|earphone)\b/.test(
      haystack
    )
  ) {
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
 * relying on a generic appliance template, irrelevant electrical breaker rules
 * on mobile devices, or absolute warranty-voiding claims.
 */
export function buildProductSafetySummary(ctx: SafetyGuidanceContext): ProductSafetySummary {
  const archetype = classifyProductSafetyArchetype(ctx.category, ctx.productName);
  const productText = `${ctx.category || ""} ${ctx.productName || ""}`.toLowerCase();
  const issueText = `${ctx.reportedProblem || ""} ${(ctx.symptoms || []).join(" ")} ${ctx.physicalDamage || ""}`.toLowerCase();

  const hasBatteryThermalRisk = /\b(swell|bulg|overheat|hot|burn|smoke|spark|battery|short circuit|flame)\b/.test(issueText);
  const hasChargingPortRisk = /\b(charg|usb|cable|port|adapter|battery)\b/.test(issueText);
  const hasLeakRisk = /\b(leak|water|moisture|frost|ice|drain|condensation)\b/.test(issueText);
  const hasDisplayOrGlassRisk = /\b(crack|shatter|screen|flicker|line|display|dead pixel|green line|touch)\b/.test(issueText);
  const isMainsAppliance =
    archetype === "wet_or_refrigerant_appliance" ||
    archetype === "thermal_or_microwave_appliance" ||
    (archetype === "display_or_audio" &&
      !/\b(headphone|earbud|airpod|portable|bluetooth speaker|wireless)\b/.test(productText));
  const hasMainsElectricalRisk =
    isMainsAppliance && /\b(trip|breaker|mains|wall socket|cord|outlet|voltage|shock|spark)\b/.test(issueText);

  let categoryLabel = "General Product Safety";
  let handlingBullet =
    "Follow the manufacturer's user manual and avoid invasive disassembly before service review; document visible serial numbers and symptoms with clear photos or video.";

  switch (archetype) {
    case "mobile_handheld":
      categoryLabel = "Mobile Device & Battery Precautions";
      handlingBullet = hasBatteryThermalRisk
        ? "If the device feels unusually hot, swollen, or emits odor, unplug USB cables immediately, power it down if safe, and place it on a non-flammable surface away from heat; never puncture or press on a lithium battery or pry open the sealed housing."
        : "Back up personal data cleanly, record the IMEI or serial number and external condition before handover, and avoid prying open adhesive glass or sealed frames so the handset stays intact for provider inspection.";
      break;
    case "computing":
      categoryLabel = "Computing & Electronics Precautions";
      handlingBullet = hasBatteryThermalRisk
        ? "Disconnect the charger, power down the computer if hot or battery-swollen, and avoid opening sealed battery modules; back up important files before service intake."
        : "Back up important data and note system serial numbers and error messages; avoid breaking tamper-sensitive internal seals and follow provider-approved diagnostics first.";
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
        "Disconnect the power supply or remove removable battery packs before checking external intake vents, filters, or blades for obstructions; avoid opening sealed motor housings.";
      break;
    case "display_or_audio":
      categoryLabel = "Display & Audio Equipment Precautions";
      handlingBullet = isMainsAppliance
        ? "Switch off and unplug from AC mains if electrical hum, flicker, or burning odor occurs; never open rear display enclosures or apply harsh solvents to coated screens."
        : "Power off the device, avoid twisting hinges or opening sealed housings, and document audio or connection symptoms with a brief video before service review.";
      break;
  }

  let defectBullet: string | undefined;
  if (archetype === "mobile_handheld") {
    if (hasChargingPortRisk && !hasBatteryThermalRisk) {
      defectBullet =
        "Charging & Port Precaution: Stop using any questionable cables or fast chargers, inspect the charging port visually only (never insert metal pins), and photograph any visible connector wear.";
    } else if (hasLeakRisk) {
      defectBullet =
        "Moisture Precaution: Keep the phone powered off and unplugged, dry external surfaces gently without applying high heat, and preserve liquid-indicator condition for inspection.";
    } else if (hasDisplayOrGlassRisk) {
      defectBullet =
        "Display Inspection Precaution: Capture well-lit photos of the screen from multiple angles before submission showing external glass condition and defect visibility.";
    }
  } else if (hasBatteryThermalRisk && archetype !== "computing") {
    defectBullet =
      "Thermal / Safety Precaution: Disconnect power immediately if overheating, smoke, or sparks occur, and highlight this safety symptom when contacting support.";
  } else if (hasLeakRisk && isMainsAppliance) {
    defectBullet =
      "Liquid / Leak Precaution: Keep pooled water away from wall sockets and turn off supply valves or power only if safe to reach.";
  } else if (hasMainsElectricalRisk) {
    defectBullet =
      "Mains Electrical Precaution: Avoid repeatedly resetting a tripping wall breaker or using frayed mains cords; have qualified provider service inspect the unit.";
  }

  const returnBullet =
    "Wait for written provider-approved inspection, collection, or return instructions — along with any reference or authorization number required by that provider — before dispatching the product.";

  return {
    archetype,
    categoryLabel,
    handlingBullet,
    returnBullet,
    defectBullet,
  };
}

/**
 * Filters out irrelevant mains-appliance/breaker guidance for handheld or battery
 * electronics and removes absolute warranty-voiding claims or mandatory-RMA phrasing.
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
    const lower = t.toLowerCase();
    const isMainsAppliance =
      safety.archetype === "wet_or_refrigerant_appliance" ||
      safety.archetype === "thermal_or_microwave_appliance";
    if (
      !isMainsAppliance &&
      /\b(circuit\s*breaker|tripping\s*breaker|breaker\s*trip|wall\s*outlet|wall\s*socket|mains\s*cord|mains\s*cable|mains\s*plug|power\s*cord|damaged\s*cord|appliance\s*casing|high-voltage\s*capacitor|refrigerant)\b/.test(
        lower
      )
    ) {
      return safety.handlingBullet;
    }
    return t
      .replace(
        /\bunauthorized repairs?\s+(?:always|automatically)?\s*void(?:s)?\s+(?:the\s+|manufacturer\s+|your\s+)?warrant(?:y|ies)\b/gi,
        "follow provider-approved service procedures so coverage eligibility is not disputed"
      )
      .replace(
        /\bvoid(?:s|ing)?\s+(?:the\s+|manufacturer\s+|your\s+)?warrant(?:y|ies)\b/gi,
        "could lead to disputed coverage under policy terms"
      )
      .replace(
        /\b(mandatory rma|official rma number|rma number is required)\b/gi,
        "written provider instructions and any required reference number"
      );
  };

  const step1Desc =
    ctx.hasPolicyDocument
      ? "Confirm the model, serial number, purchase date, and relevant written policy terms, and capture clear non-invasive photos or video of the defect and external condition."
      : "Confirm the model, serial number, purchase date, and proof of purchase, and capture clear non-invasive photos or video of the defect and external condition before handling.";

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
        "Contact official support through verified channels in your warranty document or manufacturer site, sharing your serial number and defect timeline.",
      urgency: "standard",
      safety_precaution: safety.handlingBullet,
      rma_dependent: false,
    });
  } else {
    actions.push({
      step: 2,
      title: "Request official written warranty terms & approved diagnostic options",
      description: `Contact ${ctx.provider || "the manufacturer or seller"}'s official support channel to obtain written warranty terms for this exact model and region and confirm approved inspection steps.`,
      urgency: "standard",
      safety_precaution: safety.handlingBullet,
      rma_dependent: false,
    });
  }

  // Include at most 1 relevant, non-redundant model action filtered cleanly by archetype
  if (Array.isArray(modelActions)) {
    for (const candidate of modelActions) {
      if (!candidate?.title || !candidate?.description) continue;
      const lower = `${candidate.title} ${candidate.description} ${candidate.safety_precaution || ""}`.toLowerCase();
      if (
        safety.archetype !== "wet_or_refrigerant_appliance" &&
        safety.archetype !== "thermal_or_microwave_appliance" &&
        /\b(appliance\s*casing|high-voltage\s*capacitor|open\s*appliance|circuit\s*breaker|tripping\s*breaker|wall\s*outlet|wall\s*socket|mains\s*cord|power\s*cord|damaged\s*cord|refrigerant)\b/.test(
          lower
        )
      ) {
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
    title: "Await written provider inspection, collection, or return instructions",
    description:
      "Request written provider-approved inspection, drop-off, collection, or return instructions — and any reference number required by that provider — before dispatching the product.",
    urgency: "standard",
    safety_precaution: safety.returnBullet,
    rma_dependent: true,
  });

  return actions.map((item, idx) => ({ ...item, step: idx + 1 }));
}
