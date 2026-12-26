"use client";

import { useState } from "react";

interface DishThumbProps {
  name: string;
  cuisine?: string;
  vegType?: "veg" | "egg" | "nonveg";
  size?: "sm" | "md";
}

interface DishVisual {
  url: string;
  bg: string;
  emoji: string;
}

const DISH_VISUALS: Array<[RegExp, DishVisual]> = [
  [
    /\b(dosa|uttapam|masala dosa|mysore)\b/i,
    { url: "https://images.unsplash.com/photo-1668236543090-82eba5ee5976?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-amber-100 to-orange-100", emoji: "🥞" },
  ],
  [
    /\b(idli|vada|upma|pongal|sambar)\b/i,
    { url: "https://images.unsplash.com/photo-1589301760014-d929f3979dbc?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-stone-100 to-amber-100", emoji: "🍚" },
  ],
  [
    /\b(biryani|pulao|hyderabadi)\b/i,
    { url: "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-orange-100 to-red-100", emoji: "🍛" },
  ],
  [
    /\b(paneer|tikka|makhani|palak|kadai|dal|rajma|chole)\b/i,
    { url: "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-orange-100 to-amber-100", emoji: "🥘" },
  ],
  [
    /\b(chicken|mutton|kebab|tandoori|chettinad|butter chicken|nihari|rogan)\b/i,
    { url: "https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-red-100 to-orange-100", emoji: "🍗" },
  ],
  [
    /\b(noodles?|hakka|chowmein|ramen|schezwan|manchurian|chilli)\b/i,
    { url: "https://images.unsplash.com/photo-1585032226651-759b368d7246?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-amber-100 to-yellow-100", emoji: "🍜" },
  ],
  [
    /\b(fried rice|rice)\b/i,
    { url: "https://images.unsplash.com/photo-1603133872878-684f208fb84b?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-yellow-100 to-amber-100", emoji: "🍚" },
  ],
  [
    /\b(momo|momos|dumpling|spring roll)\b/i,
    { url: "https://images.unsplash.com/photo-1534422298391-e4f8c172dddb?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-amber-100 to-stone-100", emoji: "🥟" },
  ],
  [
    /\b(samosa|pakora|bhaji|vada pav|chaat|pani puri|dabeli|roll|kathi|kachori|tikki)\b/i,
    { url: "https://images.unsplash.com/photo-1601050690597-df0568f70950?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-amber-100 to-orange-100", emoji: "🥟" },
  ],
  [
    /\b(naan|roti|paratha|kulcha|bhatura|puri)\b/i,
    { url: "https://images.unsplash.com/photo-1626074353765-517a681e40be?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-amber-100 to-yellow-100", emoji: "🫓" },
  ],
  [
    /\b(prawn|prawns|shrimp|fish|crab|lobster|seafood|salmon)\b/i,
    { url: "https://images.unsplash.com/photo-1559737558-2f5a35f4523b?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-sky-100 to-cyan-100", emoji: "🦐" },
  ],
  [
    /\b(egg|omelette|anda|bhurji)\b/i,
    { url: "https://images.unsplash.com/photo-1525351484163-7529414344d8?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-yellow-100 to-amber-100", emoji: "🍳" },
  ],
  [
    /\b(gulab jamun|rasmalai|kheer|halwa|jalebi|mithai|sweet|cake|brownie|ice cream|kulfi|dessert|pastry)\b/i,
    { url: "https://images.unsplash.com/photo-1551024601-bec78aea704b?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-pink-100 to-amber-100", emoji: "🍮" },
  ],
  [
    /\b(chai|tea|coffee|lassi|juice|shake|mojito|drink|smoothie)\b/i,
    { url: "https://images.unsplash.com/photo-1544787219-7f47ccb76574?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-amber-100 to-orange-100", emoji: "☕" },
  ],
  [
    /\b(salad|soup|bowl|oats|sprouts|grilled|healthy|quinoa)\b/i,
    { url: "https://images.unsplash.com/photo-1512621776951-a57141f2eefd?w=160&h=160&fit=crop&auto=format&q=70", bg: "from-emerald-100 to-lime-100", emoji: "🥗" },
  ],
];

const FALLBACK_VISUAL: DishVisual = {
  url: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=160&h=160&fit=crop&auto=format&q=70",
  bg: "from-orange-100 to-amber-100",
  emoji: "🍽️",
};

function pickVisual(name: string, cuisine?: string): DishVisual {
  const haystack = `${name} ${cuisine ?? ""}`;
  for (const [re, visual] of DISH_VISUALS) {
    if (re.test(haystack)) return visual;
  }
  return FALLBACK_VISUAL;
}

export function DishThumb({ name, cuisine, vegType, size = "md" }: DishThumbProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const visual = pickVisual(name, cuisine);
  const dims = size === "sm" ? "h-12 w-12 rounded-lg" : "h-16 w-16 rounded-xl";
  const dotColor =
    vegType === "veg"
      ? "bg-emerald-600"
      : vegType === "egg"
      ? "bg-amber-500"
      : vegType === "nonveg"
      ? "bg-red-600"
      : null;

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-stone-200/80 bg-gradient-to-br ${visual.bg} ${dims}`}
    >
      {!imgFailed ? (
        <img
          src={visual.url}
          alt={name}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-xl">
          {visual.emoji}
        </div>
      )}
      {dotColor && (
        <span
          className="absolute bottom-1 right-1 flex h-3 w-3 items-center justify-center rounded-sm border border-white bg-white/90 shadow-sm"
          title={vegType}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
        </span>
      )}
    </div>
  );
}
