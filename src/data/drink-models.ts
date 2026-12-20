// What each signature drink is made of: its cup, its files and its layers, bottom to top.
// The models come from scripts/cups/ (brand/blender/cups.blend); a layer's name is its object's name in the GLB.
// A new drink = a model there and an entry here; menu.ts then picks it with `featured.model`.

export type DrinkLayer = {
  /** objects in the GLB that arrive together */
  parts: readonly string[];
  /** the height (cm) where a kanji stroke slides in and the layer opens from */
  at: number;
  /** what the white stroke turns into on its way in */
  color: string;
  /** ice: sinks a little into place once it is in */
  settles?: true;
};

export type DrinkRecipe = {
  /** in public/models; `-lite` is for low-end phones */
  file: string;
  /** paper: the strokes wrap around the cup as its wave. clear: the strokes become the layers */
  cup: "paper" | "clear";
  /** cm, without the lid */
  height: number;
  /** cm: the drink's surface, where the camera looks when it rises */
  surface: number;
  layers: readonly DrinkLayer[];
};

export const drinkModels = {
  "hot-chocolate": { file: "cup-hot-chocolate", cup: "paper", height: 12, surface: 11, layers: [] },
  "iced-rose": {
    file: "cup-iced-rose",
    cup: "clear",
    height: 12.7,
    surface: 11.4,
    layers: [
      { parts: ["latte"], at: 3, color: "#cfa384" },
      { parts: ["foam", "ice"], at: 9.6, color: "#f0bcc3" },
    ],
  },
  "iced-matcha": {
    file: "cup-iced-matcha",
    cup: "clear",
    height: 12.7,
    surface: 11.4,
    layers: [
      { parts: ["milk"], at: 2.6, color: "#f3f1ec" },
      { parts: ["matcha"], at: 7.6, color: "#6c8a45" },
      { parts: ["ice"], at: 11, color: "#a9bb78", settles: true },
    ],
  },
} as const satisfies Record<string, DrinkRecipe>;

export type DrinkModel = keyof typeof drinkModels;

export const recipeOf = (model: DrinkModel): DrinkRecipe => drinkModels[model];
