import { Diet } from "./types.js";

export type DetectedLanguage = "en" | "hinglish" | "hi";

export type ParsedIntentType =
  | "greeting"
  | "search"
  | "menu"
  | "add"
  | "remove"
  | "update_qty"
  | "view_cart"
  | "preview"
  | "confirm"
  | "cancel_confirm"
  | "track"
  | "cancel_order"
  | "recommend"
  | "clarify"
  | "unknown";

export interface ParsedUtterance {
  raw: string;
  language: DetectedLanguage;
  intent: ParsedIntentType;
  quantity: number | null;
  quantityAmbiguous: boolean;
  budget: number | null;
  maxEtaMinutes: number | null;
  dietHint: Diet | null;
  allergenHints: string[];
  spicy: boolean;
  light: boolean;
  cuisineHint: string | null;
  dishQuery: string | null;
  restaurantQuery: string | null;
  orderId: string | null;
  restaurantId: string | null;
  dishId: string | null;
  isAddAnother: boolean;
}

const DEVANAGARI_RE = /[\u0900-\u097F]/;

const HINGLISH_MARKERS =
  /\b(mujhe|chahiye|kar\s*do|kardo|bhi|ek|do|teen|chaar|char|paanch|panch|das|andar|rakhna|kya|hai|hain|mera|meri|mere|kahan|tak|pahucha|pahuncha|isko|hata|hatao|nikal|dikhao|dikha|batao|bata|khaana|khana|khane|sasta|teekha|tikha|thoda|zyada|kam|aur|nahi|nahin|haan|ha|abhi|baad|mein|se|ke|ko|ka|ki|wala|wali|wale|plz|bhai|yaar)\b/i;

export function detectLanguage(text: string): DetectedLanguage {
  if (DEVANAGARI_RE.test(text)) return "hi";
  if (HINGLISH_MARKERS.test(text)) return "hinglish";
  return "en";
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1, a: 1, an: 1, ek: 1, "एक": 1,
  two: 2, couple: 2, do: 2, "दो": 2,
  three: 3, teen: 3, "तीन": 3,
  four: 4, chaar: 4, char: 4, "चार": 4,
  five: 5, paanch: 5, panch: 5, "पांच": 5, "पाँच": 5,
  six: 6, chhah: 6, chhe: 6, "छह": 6,
  seven: 7, saat: 7, "सात": 7,
  eight: 8, aath: 8, "आठ": 8,
  nine: 9, nau: 9, "नौ": 9,
  ten: 10, das: 10, "दस": 10,
};

const AMBIGUOUS_QTY_RE = /\b(kuch|thoda|thodi|some|few|couple of|many|bahut|zyada|dher|enough|sabke liye|for everyone|group|office)\b/i;

/** Parse natural English, Hinglish, Roman Hindi, and Devanagari Hindi food utterances. */
export function parseUtterance(text: string): ParsedUtterance {
  const raw = text.trim();
  const lower = raw.toLowerCase();
  const language = detectLanguage(raw);

  // Extract explicit IDs
  const orderIdMatch = raw.match(/\b(ORD-[A-Z0-9-]+)\b/i);
  const restIdMatch = raw.match(/\b(R\d{3})\b/i);
  const dishIdMatch = raw.match(/\b(D\d{4})\b/i);

  // Extract budget (English + Hinglish + Hindi)
  let budget: number | null = null;
  const budgetPatterns = [
    /(?:under|below|within|less\s+than|max|budget|upto|up\s+to)\s*(?:rs\.?|inr|₹)?\s*(\d{2,5})/i,
    /(?:rs\.?|inr|₹)?\s*(\d{2,5})\s*(?:ke\s+andar|ke\s+neeche|ke\s+niche|tak|mein|me|budget|rupees?|rupaye|रुपये|रुपए|के\s+अंदर|से\s+कम)/i,
    /₹\s*(\d{2,5})/,
  ];
  for (const re of budgetPatterns) {
    const m = raw.match(re);
    if (m) {
      budget = Number(m[1]);
      break;
    }
  }

  // Extract max ETA
  let maxEtaMinutes: number | null = null;
  const etaMatch = raw.match(/(?:in|within|under|arrives?\s+in)\s*(\d{1,3})\s*(?:min|mins|minutes|मिनट)/i);
  if (etaMatch) maxEtaMinutes = Number(etaMatch[1]);

  // Diet hints
  let dietHint: Diet | null = null;
  if (/\bjain\b/i.test(raw) || raw.includes("जैन")) dietHint = "jain";
  else if (/\b(eggetarian|egg\s*only|eggiterian)\b/i.test(raw)) dietHint = "eggetarian";
  else if (/\b(non[\s-]?veg|chicken|mutton|fish|prawn|seafood)\b/i.test(raw) || /(चिकन|मटन|मछली)/.test(raw)) dietHint = "nonveg";
  else if (/\b(vegetarian|pure\s*veg|veg)\b/i.test(raw) || /(शाकाहारी|वेज)/.test(raw)) dietHint = "veg";

  // Allergen hints
  const allergenHints: string[] = [];
  const allergenMap: Array<[RegExp, string]> = [
    [/(?:no|without|allergic\s+to|free\s+of|bina|नहीं|बिना|एलर्जी)\s+(?:the\s+)?(?:peanuts?|groundnuts?|मूंगफली)/i, "peanut"],
    [/(?:no|without|allergic\s+to|free\s+of|bina)\s+(?:the\s+)?(?:dairy|milk|lactose|paneer|दूध)/i, "dairy"],
    [/(?:no|without|allergic\s+to|free\s+of|bina)\s+(?:the\s+)?(?:gluten|wheat|ग्लूटेन)/i, "gluten"],
    [/gluten[\s-]?free/i, "gluten"],
    [/dairy[\s-]?free/i, "dairy"],
    [/peanut[\s-]?free/i, "peanut"],
    [/soy[\s-]?free/i, "soy"],
    [/(?:no|without|allergic\s+to|free\s+of|bina)\s+(?:the\s+)?(?:soy|soya|सोया)/i, "soy"],
    [/(?:no|without|allergic\s+to|free\s+of|bina)\s+(?:the\s+)?(?:egg|eggs|anda|अंडा)/i, "egg"],
    [/(?:no|without|allergic\s+to|free\s+of|bina)\s+(?:the\s+)?(?:shellfish|prawns?|shrimp|crab)/i, "shellfish"],
    [/(?:no|without|allergic\s+to|free\s+of|bina)\s+(?:the\s+)?(?:tree[\s-]?nuts?|nuts?|cashew|almond)/i, "tree_nut"],
  ];
  for (const [re, name] of allergenMap) {
    if (re.test(raw)) allergenHints.push(name);
  }

  // Cuisine hints
  const cuisines: Array<[RegExp, string]> = [
    [/\b(biryani|biryanis|pulao|hyderabadi)\b/i, "Biryani"],
    [/\b(south\s*indian|dosa|idli|vada|upma|uttapam)\b/i, "South Indian"],
    [/\b(north\s*indian|paneer|dal|naan|roti|curry|chole|rajma|butter\s+chicken|tikka)\b/i, "North Indian"],
    [/\b(chinese|noodles?|manchurian|fried\s*rice|hakka|schezwan|momos?|spring\s*roll)\b/i, "Chinese"],
    [/\b(street\s*food|chaat|samosa|pav\s*bhaji|vada\s*pav|pani\s*puri|roll|rolls|kathi)\b/i, "Street Food"],
    [/\b(dessert|desserts|sweet|mithai|gulab\s*jamun|rasmalai|ice\s*cream|cake|brownie|halwa|kheer|lassi)\b/i, "Desserts"],
    [/\b(healthy|salad|soup|bowl|oats|sprouts|grilled)\b/i, "Healthy"],
    [/\b(seafood|fish|prawn|prawns|crab|lobster)\b/i, "Seafood"],
  ];
  let cuisineHint: string | null = null;
  for (const [re, c] of cuisines) {
    if (re.test(raw)) {
      cuisineHint = c;
      break;
    }
  }

  // Quantity extraction (avoid confusing budget/minutes with quantity)
  let quantity: number | null = null;
  const cleanedForQty = raw
    .replace(/₹\s*\d+/g, " ")
    .replace(/(?:under|below|within|budget|upto)\s*(?:rs\.?|inr)?\s*\d+/gi, " ")
    .replace(/\d+\s*(?:ke\s+andar|rupees?|rupaye|min|mins|minutes|मिनट|रुपये)/gi, " ")
    .replace(/\b[RD]\d{3,4}\b/gi, " ")
    .replace(/\b(?:house|hub|cafe|junction|corner|point|darbar|kitchen|co|express)\s+\d+\b/gi, " ");

  const digitQty = cleanedForQty.match(/(?:^|\s)(\d{1,2})(?=\s+(?:[a-z\u0900-\u097F]+|x\b))/i)
    ?? cleanedForQty.match(/\b(?:for|make\s+it|qty|quantity|set\s+to|kar\s+do|chahiye)\s+(\d{1,2})\b/i);
  if (digitQty) {
    quantity = Number(digitQty[1]);
  } else {
    const forWord = cleanedForQty.match(/\b(?:for|make\s+it)\s+(one|two|three|four|five|ek|do|teen|chaar|char|paanch|panch|das)\b/i);
    if (forWord) {
      quantity = NUMBER_WORDS[forWord[1].toLowerCase()] ?? null;
    } else {
      for (const word of cleanedForQty.split(/[\s,]+/)) {
        const w = word.toLowerCase();
        if (w in NUMBER_WORDS && w !== "a" && w !== "an") {
          // Only match word-numbers when meaningful (avoid "do" as English verb "do you have")
          if (w === "do" && /\bdo\s+(you|we|they|i|it)\b/i.test(raw)) continue;
          if (w === "do" && /\b(add\s+kar\s+do|kar\s+do|cancel\s+kar\s+do|order\s+kar\s+do|hata\s+do|bhej\s+do)\b/i.test(raw)) {
            // Check if there is an earlier "do" before a noun
            const strippedVerb = cleanedForQty.replace(/\b(kar|hata|bhej|de|rakho)\s+do\b/gi, "");
            if (!/\bdo\b/i.test(strippedVerb)) continue;
          }
          quantity = NUMBER_WORDS[w];
          break;
        }
      }
    }
  }
  const quantityAmbiguous = quantity === null && AMBIGUOUS_QTY_RE.test(raw);
  const spicy = /\b(spicy|hot|teekha|tikha|masaledar|तीखा)\b/i.test(raw);
  const light = /\b(light|halka|healthy|mild|simple|हल्का)\b/i.test(raw);
  const isAddAnother = /\b(bhi|also|aur|plus|another|one more|और|भी)\b/i.test(raw);

  // Extract restaurant mention (e.g., "from Spice House 7", "from Chaat Hub 1")
  const restNameMatch = raw.match(/\bfrom\s+([A-Za-z][A-Za-z0-9\s]{2,30}?)(?:\s*,|\s+and|\s+please|\s+whatever|\s*$)/i);
  const restaurantQuery = restNameMatch ? restNameMatch[1].trim() : null;

  // Intent classification
  let intent: ParsedIntentType = "unknown";
  if (/\b(track|status|where\s+is|kahan\s*(?:tak)?\s*(?:pahucha|pahuncha|hai)|order\s+status)\b/i.test(raw) || /(कहाँ|कहां|स्थिति)/.test(raw)) {
    intent = "track";
  } else if (/\b(cancel\s+(?:the\s+|my\s+)?order|isko\s+cancel|order\s+cancel|cancel\s+kar\s*do)\b/i.test(raw) || /(रद्द|कैंसिल)/.test(raw)) {
    intent = "cancel_order";
  } else if (/\b(preview|checkout|check\s+out|final\s+(?:bill|total|amount)|summary|bill\s+dikhao|kitna\s+(?:hua|total))\b/i.test(raw)) {
    intent = "preview";
  } else if (/\b(view\s+cart|show\s+cart|my\s+cart|what(?:'s|s|\s+is)\s+in\s+(?:my\s+)?cart|cart\s+dikhao|cart\s+mein\s+kya)\b/i.test(raw) || raw.includes("कार्ट")) {
    intent = "view_cart";
  } else if (/\b(remove|delete|hata|hatao|nikal|nikalo|drop)\b/i.test(raw) || /(हटा|निकाल)/.test(raw)) {
    intent = "remove";
  } else if (/^\s*(hi|hello|hey|namaste|namaskar|hola)\b[!. ]*$/i.test(raw) || /^\s*नमस्ते\s*[!.। ]*$/.test(raw)) {
    intent = "greeting";
  } else if (/\b(something\s+nice|anything\s+good|kuch\s+accha|kuch\s+bhi|surprise\s+me|what\s+should\s+i\s+eat)\b/i.test(raw)) {
    intent = "clarify";
  } else if (/^\s*make\s+it\s+(two|three|four|five|\d+)\s*[.!]*$/i.test(raw)) {
    intent = "clarify";
  } else if (/\b(recommend|suggest|weather|rainy|baaris|barish|thand|garmi|breakfast|lunch|dinner|snack|nashta)\b/i.test(raw) && !/\b(add|order|chahiye)\b/i.test(raw)) {
    intent = "recommend";
  } else if (/\b(menu|show\s+menu|menu\s+dikhao)\b/i.test(raw) || raw.includes("मेनू") || (restIdMatch && !dishIdMatch && !/\badd\b/i.test(raw))) {
    intent = "menu";
  } else if (/\b(add|chahiye|mangwa|manga|bhej\s*do|daal\s*do|le\s*lo|i\s+want|please\s+get|give\s+me|order\s+\d+|order\s+(?:one|two|three|a|an))\b/i.test(raw) || /(चाहिए|जोड़ो|ऐड|मंगवा)/.test(raw) || dishIdMatch || (quantity !== null && cuisineHint !== null && budget === null && !/\b(dikhao|show|find|search|available)\b/i.test(raw))) {
    intent = "add";
  } else if (/\b(yes|confirm|place\s+order|order\s+kar\s*do|haan)\b/i.test(raw) || /(हाँ|कन्फर्म)/.test(raw)) {
    intent = "confirm";
  } else if (/\b(find|search|show|list|dikhao|available|hai\s+kya|kya\s+hai|options|near\s+me|restaurants?|food)\b/i.test(raw) || /(खोजो|दिखाओ|उपलब्ध)/.test(raw) || cuisineHint || dietHint || budget !== null) {
    intent = "search";
  }

  // Extract clean dish query by stripping filler verbs/constraints
  let dishQuery: string | null = raw
    .replace(/₹\s*\d+/g, " ")
    .replace(/\b(mujhe|please|plz|can i get|i want|give me|order|add|bhi|kar do|kardo|chahiye|ek|do|teen|chaar|char|paanch|panch|das|one|two|three|four|five|ten|make it|for two|for the office|for me|under|below|within|budget|ke andar|rakhna|hai kya|available|without|no|allergic to|remove|hatao|hata|nikal|nikalo|from|near me|show me|find|search|jaise|a|an|the|some|light|spicy|and|also|aur|ko|ka|ki|mein|me|se|par|pe|मुझे|चाहिए|ऐड|कर|दो|भी|एक|अंदर|के|बिना|हटाओ)\b/gi, " ")
    .replace(/\b\d{1,5}\b/g, " ")
    .replace(/\b[RD]\d{3,4}\b/gi, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (dishQuery.length < 2) dishQuery = null;

  return {
    raw,
    language,
    intent,
    quantity,
    quantityAmbiguous,
    budget,
    maxEtaMinutes,
    dietHint,
    allergenHints,
    spicy,
    light,
    cuisineHint,
    dishQuery,
    restaurantQuery,
    orderId: orderIdMatch ? orderIdMatch[1].toUpperCase() : null,
    restaurantId: restIdMatch ? restIdMatch[1].toUpperCase() : null,
    dishId: dishIdMatch ? dishIdMatch[1].toUpperCase() : null,
    isAddAnother,
  };
}
