import rattle from "@/assets/refined-toy-rattle.png.asset.json";
import teddy from "@/assets/refined-toy-teddy.png.asset.json";
import rings from "@/assets/refined-toy-rings.png.asset.json";
import ball from "@/assets/refined-toy-ball.png.asset.json";
import car from "@/assets/refined-toy-car.png.asset.json";
import racingCar from "@/assets/refined-toy-racingcar.png.asset.json";
import blocks from "@/assets/refined-toy-blocks.png.asset.json";
import magneticTiles from "@/assets/refined-toy-magnetiles.png.asset.json";
import cups from "@/assets/refined-toy-cups.png.asset.json";
import xylophone from "@/assets/refined-toy-xylophone.png.asset.json";
import puzzle from "@/assets/refined-toy-puzzle.png.asset.json";
import doll from "@/assets/refined-toy-doll.png.asset.json";
import train from "@/assets/refined-toy-train.png.asset.json";
import drum from "@/assets/refined-toy-drum.png.asset.json";
import kite from "@/assets/refined-toy-kite.png.asset.json";
import boat from "@/assets/refined-toy-boat.png.asset.json";
import rockingHorse from "@/assets/refined-toy-rockinghorse.png.asset.json";
import duck from "@/assets/refined-toy-duck.png.asset.json";
import sorter from "@/assets/refined-toy-sorter.png.asset.json";
import book from "@/assets/refined-toy-book.png.asset.json";

// Artwork only: never changes a product's category or recall matching.
// Order matters — the more specific name wins, so a "racing car" gets the
// racing car and a "stacking boat" gets the boat instead of the ring tower.
const TOY_ART = [
  { match: /\b(racing cars?|race cars?|sports cars?|buggies?|hot wheels?)\b/i, url: racingCar.url },
  { match: /\b(magna[- ]?tiles?|magnetic tiles?|magnetic build(?:ing)? (?:tiles?|set))\b/i, url: magneticTiles.url },
  { match: /\b(building blocks?|blocks?|bloks?|lego|duplo|megablocks?|bricks?)\b/i, url: blocks.url },
  { match: /\b(stacking cups?|nesting cups?|cup stack(?:ing)?|stacking cups?)\b/i, url: cups.url },
  { match: /\b(boats?|sailboats?|yachts?|bathtub boats?)\b/i, url: boat.url },
  { match: /\b(stack(?:ing|er)?|rings?|ring tower)\b/i, url: rings.url },
  { match: /\b(rattles?|maracas?)\b/i, url: rattle.url },
  { match: /\b(teddy|bears?|plush|stuffed|soft toy)\b/i, url: teddy.url },
  { match: /\b(balls?|sensory balls?)\b/i, url: ball.url },
  { match: /\b(xylophones?|glockenspiel|xylo)\b/i, url: xylophone.url },
  { match: /\b(puzzles?|peg puzzles?)\b/i, url: puzzle.url },
  { match: /\b(dolls?|rag dolls?|baby dolls?)\b/i, url: doll.url },
  { match: /\b(trains?|locomotive|train sets?)\b/i, url: train.url },
  { match: /\b(drums?|drumsticks?)\b/i, url: drum.url },
  { match: /\b(kites?)\b/i, url: kite.url },
  { match: /\b(rocking horses?)\b/i, url: rockingHorse.url },
  { match: /\b(toy cars?|wooden cars?|vehicles?|trucks?)\b/i, url: car.url },
  { match: /\b(ducks?|duckies|ducky)\b/i, url: duck.url },
  { match: /\b(shape sorters?|sorting cube|sorter)\b/i, url: sorter.url },
  { match: /\b(books?|storybook|board book)\b/i, url: book.url },
];

export function toyIllustration(name: string, fallback?: string): string | undefined {
  return TOY_ART.find(({ match }) => match.test(name))?.url ?? fallback;
}
