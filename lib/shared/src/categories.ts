export const CATEGORIES = [
  "Beverages",
  "Snacks & Sweets",
  "Cooking & Condiments",
  "Rice Grains & Noodles",
  "Canned & Dry Goods",
  "Dairy & Eggs",
  "Frozen",
  "Fresh Produce",
  "Cleaning & Household",
  "Personal Care",
  "Other",
] as const;

export type Category = (typeof CATEGORIES)[number];

export type Confidence = "high" | "medium" | "low";

export type IdentifiedProduct = {
  name: string;
  brand: string | null;
  size: string | null;
  category: Category;
  barcode: string | null;
  confidence: Confidence;
  readable: boolean;
};

// Keywords are lower-case, whitespace-separated words; multi-word entries
// match as a phrase on the normalised word sequence. Order of this table
// decides ties: more specific categories come first.
const KEYWORDS: Record<Category, string[]> = {
  Frozen: ["ayam beku", "frozen", "beku", "ice cream"],
  "Personal Care": [
    "syampu",
    "shampoo",
    "ubat gigi",
    "toothpaste",
    "conditioner",
    "deodorant",
  ],
  "Cleaning & Household": [
    "sabun",
    "soap",
    "detergent",
    "pencuci",
    "cleaner",
    "bleach",
    "tissue",
  ],
  "Dairy & Eggs": ["susu", "milk", "telur", "egg", "eggs", "cheese", "keju", "butter", "yogurt"],
  Beverages: ["kopi", "coffee", "teh", "tea", "juice", "jus", "air", "water", "cordial", "soda"],
  "Rice Grains & Noodles": ["beras", "rice", "mee", "noodle", "noodles", "bihun", "pasta", "oat", "oats"],
  "Cooking & Condiments": ["minyak", "oil", "sos", "sauce", "garam", "salt", "gula", "sugar", "kicap", "vinegar"],
  "Snacks & Sweets": ["biskut", "biscuit", "biscuits", "chips", "coklat", "chocolate", "candy", "gula-gula"],
  "Canned & Dry Goods": ["tin", "canned", "sardin", "sardine", "sardines"],
  "Fresh Produce": ["sayur", "sayuran", "buah", "fruit", "fruits", "vegetable", "vegetables"],
  Other: [],
};

const words = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean);

const KEYWORD_WORDS: Array<[Category, string[][]]> = (
  Object.entries(KEYWORDS) as Array<[Category, string[]]>
).map(([cat, kws]) => [cat, kws.map(words)]);

const containsPhrase = (haystack: string[], phrase: string[]): boolean => {
  if (phrase.length === 0) return false;
  for (let i = 0; i + phrase.length <= haystack.length; i++) {
    if (phrase.every((w, j) => haystack[i + j] === w)) return true;
  }
  return false;
};

export function suggestCategory(name: string): Category | null {
  const tokens = words(name);
  for (const [cat, phrases] of KEYWORD_WORDS) {
    if (phrases.some((p) => containsPhrase(tokens, p))) return cat;
  }
  return null;
}

export function normalizeCategory(raw: unknown): Category {
  if (raw === null || raw === undefined) return "Other";
  const text = String(raw);
  const key = text.trim().toLowerCase();
  const exact = CATEGORIES.find((c) => c.toLowerCase() === key);
  if (exact) return exact;
  return suggestCategory(text) ?? "Other";
}
