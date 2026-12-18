import pouch from "@/assets/food-pouch.png.asset.json";
import puffs from "@/assets/food-puffs.png.asset.json";
import crackers from "@/assets/food-crackers.png.asset.json";
import cereal from "@/assets/food-cereal.png.asset.json";
import yogurt from "@/assets/food-yogurt.png.asset.json";
import banana from "@/assets/food-banana.png.asset.json";
import apple from "@/assets/food-apple.png.asset.json";
import berries from "@/assets/food-berries.png.asset.json";
import avocado from "@/assets/food-avocado.png.asset.json";
import carrot from "@/assets/food-carrot.png.asset.json";
import egg from "@/assets/food-egg.png.asset.json";
import pasta from "@/assets/food-pasta.png.asset.json";
import jar from "@/assets/hd-babyfood.png";
import { toyIllustration } from "./toyIllustrations";

// Packaging wins over flavor: a banana pouch should look like a pouch.
const FOOD_ART = [
  { match: /\b(pouch(?:es)?|squeeze|puree|purée|applesauce)\b/i, url: pouch.url },
  { match: /\b(puffs?|melts?|yogis|snacks?|bites?)\b/i, url: puffs.url },
  { match: /\b(crackers?|biscuits?|rusks?|wafers?|waffles?|wheels?|cookies?|teething biscuits?)\b/i, url: crackers.url },
  { match: /\b(cereal|oatmeal|oats?|oaty|porridge)\b/i, url: cereal.url },
  { match: /\b(yogurt|yoghurt)\b/i, url: yogurt.url },
  { match: /\b(pasta|macaroni|noodles?|spaghetti|rotini)\b/i, url: pasta.url },
  { match: /\bbananas?\b/i, url: banana.url },
  { match: /\bapples?\b/i, url: apple.url },
  { match: /\b(berries|berry|blueberries|blueberry|strawberries|strawberry|raspberries|raspberry|blackberries|blackberry)\b/i, url: berries.url },
  { match: /\bavocados?\b/i, url: avocado.url },
  { match: /\bcarrots?\b/i, url: carrot.url },
  { match: /\beggs?\b/i, url: egg.url },
];

/** Presentation only — never used to categorize food or decide recall coverage. */
export function foodIllustration(name: string): string {
  return FOOD_ART.find(({ match }) => match.test(name))?.url ?? jar;
}

/** Do not give non-food gear a food icon just because its name contains a flavor. */
export function productIllustration(name: string, categoryKey: string, fallback?: string): string | undefined {
  if (categoryKey === "baby_food") return foodIllustration(name);
  if (categoryKey === "toys" || categoryKey === "bath") return toyIllustration(name, fallback);
  return fallback;
}