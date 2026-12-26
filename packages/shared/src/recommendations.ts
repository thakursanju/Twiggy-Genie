export type TimeSlot = "breakfast" | "lunch" | "evening_snacks" | "dinner" | "late_night";
export type WeatherCondition = "rainy" | "cold" | "hot" | "pleasant" | "unknown";

export interface WeatherContext {
  city: string;
  condition: WeatherCondition;
  temperature_c: number | null;
  source: "open-meteo" | "openweather" | "fallback";
  description: string;
}

export interface ContextualRecommendationPlan {
  time_slot: TimeSlot;
  time_label: string;
  weather: WeatherContext;
  preferred_keywords: string[];
  preferred_cuisines: string[];
  reason: string;
}

export function getTimeSlot(date: Date = new Date()): { slot: TimeSlot; label: string } {
  // IST (UTC+5:30)
  const istHour = (date.getUTCHours() + 5 + Math.floor((date.getUTCMinutes() + 30) / 60)) % 24;
  if (istHour >= 5 && istHour < 11) return { slot: "breakfast", label: "Breakfast" };
  if (istHour >= 11 && istHour < 16) return { slot: "lunch", label: "Lunch" };
  if (istHour >= 16 && istHour < 19) return { slot: "evening_snacks", label: "Evening Snacks" };
  if (istHour >= 19 && istHour < 23) return { slot: "dinner", label: "Dinner" };
  return { slot: "late_night", label: "Late-Night Cravings" };
}

export function buildRecommendationPlan(
  weather: WeatherContext,
  date: Date = new Date()
): ContextualRecommendationPlan {
  const { slot, label } = getTimeSlot(date);

  const timeKeywords: Record<TimeSlot, string[]> = {
    breakfast: ["idli", "dosa", "upma", "poha", "paratha", "vada", "omelette", "chai"],
    lunch: ["thali", "biryani", "rice", "dal", "roti", "paneer", "curry", "bowl"],
    evening_snacks: ["chai", "coffee", "samosa", "pakora", "chaat", "roll", "vada", "momos"],
    dinner: ["biryani", "paneer", "naan", "curry", "noodles", "dosa", "chicken", "dal"],
    late_night: ["biryani", "roll", "noodles", "fried rice", "dosa", "maggi", "dessert", "brownie"],
  };
  const timeCuisines: Record<TimeSlot, string[]> = {
    breakfast: ["South Indian", "Healthy"],
    lunch: ["North Indian", "Biryani", "South Indian"],
    evening_snacks: ["Street Food", "Desserts"],
    dinner: ["North Indian", "Biryani", "Chinese", "South Indian"],
    late_night: ["Biryani", "Chinese", "Street Food", "Desserts"],
  };

  let keywords = [...timeKeywords[slot]];
  let cuisines = [...timeCuisines[slot]];
  let reason = `Tailored for ${label.toLowerCase()} in ${weather.city}.`;

  if (weather.condition === "rainy") {
    keywords = ["pakora", "chai", "samosa", "bhaji", "soup", "vada", "momos", "masala", ...keywords];
    cuisines = ["Street Food", "South Indian", ...cuisines];
    reason = `Rainy weather in ${weather.city}${weather.temperature_c !== null ? ` (${weather.temperature_c}°C)` : ""} — warm snacks, chai, and crispy favourites pair great with ${label.toLowerCase()}.`;
  } else if (weather.condition === "cold") {
    keywords = ["soup", "chai", "dal", "curry", "biryani", "noodles", "hot", "masala", ...keywords];
    cuisines = ["North Indian", "Chinese", "Healthy", ...cuisines];
    reason = `Chilly weather in ${weather.city}${weather.temperature_c !== null ? ` (${weather.temperature_c}°C)` : ""} — cozy soups and hot meals for ${label.toLowerCase()}.`;
  } else if (weather.condition === "hot") {
    keywords = ["lassi", "juice", "salad", "curd", "raita", "ice cream", "kulfi", "shake", "idli", "coffee", ...keywords];
    cuisines = ["Healthy", "Desserts", "South Indian", ...cuisines];
    reason = `Warm weather in ${weather.city}${weather.temperature_c !== null ? ` (${weather.temperature_c}°C)` : ""} — cool drinks and lighter plates for ${label.toLowerCase()}.`;
  }

  return {
    time_slot: slot,
    time_label: label,
    weather,
    preferred_keywords: [...new Set(keywords)],
    preferred_cuisines: [...new Set(cuisines)],
    reason,
  };
}

/** Map Open-Meteo WMO weather codes to high-level condition. */
export function mapWmoCodeToCondition(code: number, tempC: number): WeatherCondition {
  // Drizzle, rain, showers, thunderstorm
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99)) {
    return "rainy";
  }
  if (tempC <= 18) return "cold";
  if (tempC >= 30) return "hot";
  return "pleasant";
}

/** Fetch live weather with strict timeout and graceful fallback (never fabricates weather). */
export async function fetchWeatherForCity(
  city: string,
  lat: number,
  lng: number,
  options?: { provider?: string; openWeatherApiKey?: string; fetchImpl?: typeof fetch }
): Promise<WeatherContext> {
  const f = options?.fetchImpl ?? fetch;
  const provider = (options?.provider ?? process.env.WEATHER_PROVIDER ?? "open-meteo").toLowerCase();
  const owKey = options?.openWeatherApiKey ?? process.env.OPENWEATHER_API_KEY;

  if (provider === "none" || provider === "disabled") {
    return {
      city,
      condition: "unknown",
      temperature_c: null,
      source: "fallback",
      description: "Live weather disabled; showing time-of-day recommendations.",
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      if (owKey && provider === "openweather") {
        const res = await f(
          `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lng}&units=metric&appid=${encodeURIComponent(owKey)}`,
          { signal: controller.signal }
        );
        if (!res.ok) throw new Error(`OpenWeather HTTP ${res.status}`);
        const data = (await res.json()) as {
          main?: { temp?: number };
          weather?: Array<{ main?: string; description?: string }>;
        };
        const temp = typeof data.main?.temp === "number" ? Math.round(data.main.temp) : null;
        const mainW = (data.weather?.[0]?.main ?? "").toLowerCase();
        let condition: WeatherCondition = "pleasant";
        if (/rain|drizzle|thunder|storm/.test(mainW)) condition = "rainy";
        else if (temp !== null && temp <= 18) condition = "cold";
        else if (temp !== null && temp >= 30) condition = "hot";
        return {
          city,
          condition,
          temperature_c: temp,
          source: "openweather",
          description: data.weather?.[0]?.description ?? condition,
        };
      }

      // Default keyless live weather via Open-Meteo
      const res = await f(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code`,
        { signal: controller.signal }
      );
      if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
      const data = (await res.json()) as {
        current?: { temperature_2m?: number; weather_code?: number };
      };
      const temp = typeof data.current?.temperature_2m === "number"
        ? Math.round(data.current.temperature_2m)
        : null;
      const code = typeof data.current?.weather_code === "number" ? data.current.weather_code : 0;
      const condition = temp !== null ? mapWmoCodeToCondition(code, temp) : "unknown";
      return {
        city,
        condition,
        temperature_c: temp,
        source: "open-meteo",
        description: `${condition}${temp !== null ? `, ${temp}°C` : ""}`,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return {
      city,
      condition: "unknown",
      temperature_c: null,
      source: "fallback",
      description: "Live weather unavailable; falling back to time-of-day recommendations.",
    };
  }
}
