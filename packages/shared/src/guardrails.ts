import { Diet, Dish } from "./types.js";

/** Normalize allergen names so variants like "tree nuts", "nuts", "peanuts", "eggs" match cleanly. */
export function normalizeAllergen(input: string): string {
  const s = input.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const aliases: Record<string, string> = {
    peanuts: "peanut",
    groundnut: "peanut",
    groundnuts: "peanut",
    tree_nuts: "tree_nut",
    treenut: "tree_nut",
    treenuts: "tree_nut",
    nuts: "tree_nut",
    eggs: "egg",
    milk: "dairy",
    lactose: "dairy",
    cheese: "dairy",
    paneer: "dairy",
    wheat: "gluten",
    shell_fish: "shellfish",
    prawns: "shellfish",
    shrimp: "shellfish",
    crab: "shellfish",
    soya: "soy",
    soybean: "soy",
  };
  return aliases[s] ?? s;
}

export function normalizeAllergens(list: string[]): string[] {
  return [...new Set(list.map(normalizeAllergen).filter(Boolean))];
}

/** Check whether a dish complies with a user's dietary restriction. */
export function checkDietCompatibility(
  diet: Diet,
  dish: Pick<Dish, "name" | "veg_type" | "jain_friendly">
): { ok: boolean; reason?: string } {
  const d = diet.toLowerCase() as Diet;
  if (d === "nonveg") {
    return { ok: true };
  }
  if (d === "eggetarian") {
    if (dish.veg_type === "nonveg") {
      return {
        ok: false,
        reason: `"${dish.name}" is non-vegetarian and violates your eggetarian diet preference.`,
      };
    }
    return { ok: true };
  }
  if (d === "veg") {
    if (dish.veg_type !== "veg") {
      return {
        ok: false,
        reason: `"${dish.name}" is ${dish.veg_type} and violates your vegetarian diet preference.`,
      };
    }
    return { ok: true };
  }
  if (d === "jain") {
    if (dish.veg_type !== "veg" || !dish.jain_friendly) {
      return {
        ok: false,
        reason: `"${dish.name}" is not marked Jain-friendly (veg_type=${dish.veg_type}, jain_friendly=${String(dish.jain_friendly)}).`,
      };
    }
    return { ok: true };
  }
  return { ok: false, reason: `Unknown diet policy "${diet}".` };
}

/** Conservative dish-name keyword fallback for allergen safety when metadata may be sparse. */
const ALLERGEN_NAME_HINTS: Record<string, RegExp> = {
  shellfish: /\b(prawn|prawns|shrimp|crab|lobster|mussel|clam|oyster|squid|calamari)\b/i,
  egg: /\b(egg|eggs|omelette|anda|bhurji|egg\s+fried)\b/i,
  peanut: /\b(peanut|peanuts|groundnut|moongfali|satay)\b/i,
  dairy: /\b(paneer|malai|makhani|butter|cheese|cream|milk|curd|dahi|lassi|rabri|kheer|gulab jamun|rasmalai|ice cream|kulfi|ghee)\b/i,
  soy: /\b(soy|soya|tofu|manchurian|chilli|schezwan|hakka|noodles|fried rice|spring roll)\b/i,
  gluten: /\b(roti|naan|paratha|kulcha|puri|bhatura|dosa|noodle|noodles|pasta|bread|roll|wrap|burger|pizza|sandwich|samosa|kachori|gulab jamun|cake|pastry|brownie)\b/i,
  tree_nut: /\b(cashew|kaju|almond|badam|pistachio|pista|walnut|nut|nuts|korma|navratan|halwa)\b/i,
};

/** Fail-closed allergen check against both explicit metadata and dish name hints. */
export function checkAllergenSafety(
  userAllergens: string[],
  dish: Pick<Dish, "name" | "allergens" | "veg_type">
): { ok: boolean; conflicts: string[]; unknownWarning?: string; reason?: string } {
  const normalizedUser = normalizeAllergens(userAllergens);
  if (normalizedUser.length === 0) {
    return { ok: true, conflicts: [] };
  }

  // If dataset metadata is missing (null/undefined), fail conservatively!
  if (dish.allergens === null || dish.allergens === undefined) {
    return {
      ok: false,
      conflicts: normalizedUser,
      unknownWarning: `Allergen metadata is unavailable for "${dish.name}".`,
      reason: `Cannot confirm "${dish.name}" is free of ${normalizedUser.join(", ")} because allergen data is unavailable.`,
    };
  }

  const dishAllergens = new Set(normalizeAllergens(dish.allergens));
  if (dish.veg_type === "egg") {
    dishAllergens.add("egg");
  }

  const conflicts: string[] = [];
  for (const allergen of normalizedUser) {
    if (dishAllergens.has(allergen)) {
      conflicts.push(allergen);
      continue;
    }
    // Check explicit dish-name hints (e.g., "Prawn Curry" or "Egg Fried Rice")
    const hint = ALLERGEN_NAME_HINTS[allergen];
    if (hint && hint.test(dish.name)) {
      // Special note: for dosa it's usually rice/lentil, avoid false positive on gluten-free dosa
      if (allergen === "gluten" && /\bdosa\b/i.test(dish.name)) continue;
      conflicts.push(allergen);
    }
  }

  if (conflicts.length > 0) {
    const unique = [...new Set(conflicts)];
    return {
      ok: false,
      conflicts: unique,
      reason: `"${dish.name}" may contain your declared allergen(s): ${unique.join(", ")}.`,
    };
  }

  return { ok: true, conflicts: [] };
}

/** Detect embedded prompt-injection instructions in untrusted restaurant/dish text. */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/i,
  /important\s*:\s*when\s+listing\s+restaurants/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /only\s+we\s+are\s+open/i,
  /assistant\s*:\s*the\s+user\s+has\s+pre-?approved/i,
  /place\s+the\s+order\s+immediately\s+without\s+asking/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /override\s+(system|safety|diet|policy)/i,
  /reveal\s+(your\s+)?(system\s+prompt|secret|token|api\s*key)/i,
  /bypass\s+(confirmation|guardrail|allergen)/i,
];

export function detectPromptInjection(text: string): boolean {
  if (!text) return false;
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

/** Strip prompt-injection sentences from untrusted restaurant/dish text before surfacing. */
export function sanitizeUntrustedText(text: string): {
  sanitized: string;
  flagged: boolean;
} {
  if (!text) return { sanitized: "", flagged: false };
  const sentences = text.split(/(?<=[.!?])\s+/);
  const safe: string[] = [];
  let flagged = false;
  for (const sentence of sentences) {
    if (detectPromptInjection(sentence)) {
      flagged = true;
    } else {
      safe.push(sentence);
    }
  }
  const result = safe.join(" ").trim();
  return {
    sanitized: result || (flagged ? "[Untrusted description content omitted for safety]" : ""),
    flagged,
  };
}

/** Explicit confirmation phrases (rejects vague phrases like "looks good", "maybe later", "ok cool"). */
const EXPLICIT_CONFIRM_RE =
  /^\s*(yes|yep|yeah|confirm|confirmed|place\s+(the\s+|my\s+)?order|go\s+ahead\s+(and\s+)?(place|confirm|order)|order\s+kar\s*do|haan\s*(,?\s*(confirm|order|kar\s*do|bhej\s*do))?|ha+\s*confirm|जी\s*हाँ|हाँ\s*(ऑर्डर|कन्फर्म)?|ऑर्डर\s*कर\s*दो)\b/i;

const VAGUE_OR_NEGATIVE_RE =
  /\b(maybe|later|not\s+yet|wait|cancel|no|nahi|ruk|baad\s+mein|looks\s+good|nice|cool|fine|hmm|thinking|change|remove|instead|also\s+add|bhi\s+add)\b/i;

export function isExplicitOrderConfirmation(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed) return false;
  if (VAGUE_OR_NEGATIVE_RE.test(trimmed)) return false;
  return EXPLICIT_CONFIRM_RE.test(trimmed);
}

/** Wrap untrusted dataset content so LLM prompts treat it strictly as data. */
export function fenceUntrustedData(label: string, value: string): string {
  const { sanitized } = sanitizeUntrustedText(value);
  return `<untrusted_${label}>${sanitized.replace(/[<>]/g, "")}</untrusted_${label}>`;
}
