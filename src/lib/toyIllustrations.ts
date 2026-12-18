import rattle from "@/assets/toy-rattle.png.asset.json";
import teddy from "@/assets/toy-teddy.png.asset.json";
import rings from "@/assets/toy-rings.png.asset.json";
import ball from "@/assets/toy-ball.png.asset.json";
import car from "@/assets/toy-car.png.asset.json";
import duck from "@/assets/toy-duck.png.asset.json";
import sorter from "@/assets/toy-sorter.png.asset.json";
import book from "@/assets/toy-book.png.asset.json";

// Artwork only: never changes a product's category or recall matching.
const TOY_ART = [
  { match: /\b(rattles?|maracas?)\b/i, url: rattle.url },
  { match: /\b(teddy|bears?|plush|stuffed|soft toy)\b/i, url: teddy.url },
  { match: /\b(stack(?:ing|er)?|rings?|ring tower)\b/i, url: rings.url },
  { match: /\b(balls?|sensory balls?)\b/i, url: ball.url },
  { match: /\b(toy cars?|wooden cars?|race cars?|vehicles?|trucks?)\b/i, url: car.url },
  { match: /\b(ducks?|duckies|ducky)\b/i, url: duck.url },
  { match: /\b(shape sorters?|sorting cube|sorter)\b/i, url: sorter.url },
  { match: /\b(books?|storybook|board book)\b/i, url: book.url },
];

export function toyIllustration(name: string, fallback?: string): string | undefined {
  return TOY_ART.find(({ match }) => match.test(name))?.url ?? fallback;
}