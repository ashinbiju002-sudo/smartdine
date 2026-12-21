// Content for the home-page hero (src/components/smartdine-hero.tsx). Kept outside the client
// component so the server page can import it to count matching restaurants for each occasion.
//
// The tabletop and plate cut-outs are built by scripts/build-hero-table.py from local Unsplash photos
// (docs/IMAGE_CREDITS.md); each `box` is the plate's place on the table as [left, top, width, height] in
// percent, printed by that script. Rebuild the images and paste the new boxes together.

export type HeroDish = {
  name: string;
  /** A cuisine as restaurants list it, used for /restaurants?cuisine= */
  cuisine: string;
  box: [number, number, number, number];
  image: string;
};

export type HeroOccasion = {
  id: string;
  label: string;
  /** A name from components/Icon */
  icon: string;
  dishes: string[];
  /** Three headline lines; the last is set in the accent colour */
  title: [string, string, string];
  /** A real /restaurants filter (or route) that matches the occasion */
  href: string;
  cta: string;
  /** What the restaurant count below the dock means, in plain words */
  basis: string;
};

export const HERO_TABLE = {
  large: "/images/hero/table.webp",
  small: "/images/hero/table-960.webp",
  width: 1600,
  height: 1066,
  alt: "A dining table seen from above: Kerala meals, Malabar biryani, prawn curry, grilled steak, pizza, fettuccine, a salad bowl, raspberry cake and two coffees",
};

export const HERO_DISHES: Record<string, HeroDish> = {
  kerala: { name: "Kerala meals", cuisine: "Kerala", box: [4.75, 7.129, 28.0, 42.026], image: "/images/hero/dish-kerala.webp" },
  biryani: { name: "Malabar biryani", cuisine: "Kerala", box: [37.625, 5.347, 21.625, 32.458], image: "/images/hero/dish-biryani.webp" },
  prawn: { name: "Prawn curry", cuisine: "Seafood", box: [58.375, 17.261, 19.5, 29.268], image: "/images/hero/dish-prawn.webp" },
  grill: { name: "Grilled steak", cuisine: "Continental", box: [76.25, 8.443, 21.938, 32.927], image: "/images/hero/dish-grill.webp" },
  pizza: { name: "Wood-fired pizza", cuisine: "Italian", box: [9.0, 57.129, 23.938, 35.929], image: "/images/hero/dish-pizza.webp" },
  pasta: { name: "Fettuccine", cuisine: "Italian", box: [37.812, 42.214, 20.625, 30.957], image: "/images/hero/dish-pasta.webp" },
  salad: { name: "Garden salad bowl", cuisine: "Continental", box: [63.438, 53.471, 20.625, 30.957], image: "/images/hero/dish-salad.webp" },
  dessert: { name: "Raspberry cake", cuisine: "Desserts", box: [41.125, 77.205, 13.375, 20.075], image: "/images/hero/dish-dessert.webp" },
  coffee: { name: "Cappuccino", cuisine: "Cafe", box: [87.125, 49.625, 10.188, 15.291], image: "/images/hero/dish-coffee.webp" },
  tea: { name: "Flat white", cuisine: "Cafe", box: [87.125, 74.015, 10.188, 15.291], image: "/images/hero/dish-tea.webp" },
};

export const HERO_OCCASIONS: HeroOccasion[] = [
  {
    id: "all",
    label: "Everything",
    icon: "grid",
    dishes: [],
    title: ["Tables in Kochi,", "planned around", "your budget"],
    href: "/restaurants",
    cta: "Browse all restaurants",
    basis: "listed on SmartDine",
  },
  {
    id: "fine",
    label: "Fine dining",
    icon: "utensils",
    dishes: ["grill", "prawn", "pasta", "salad", "dessert"],
    title: ["Fine dining", "in Kochi, rated", "4 stars and up"],
    href: "/restaurants?minRating=4&sort=price_high",
    cta: "See top-rated, priciest first",
    basis: "rated 4 stars or more",
  },
  {
    id: "family",
    label: "Family dining",
    icon: "users",
    dishes: ["kerala", "biryani", "pizza", "pasta", "dessert"],
    title: ["Family dinner", "for four or more,", "booked today"],
    href: "/restaurants?party=4&available=1",
    cta: "Find tables for 4 today",
    basis: "with a table for 4 or more",
  },
  {
    id: "cafe",
    label: "Cafés and desserts",
    icon: "coffee",
    dishes: ["coffee", "tea", "dessert", "salad"],
    title: ["Cafés in Kochi", "for coffee", "and dessert"],
    href: "/restaurants?cuisine=Cafe",
    cta: "Show cafés",
    basis: "serving café food",
  },
  {
    id: "group",
    label: "Group dining",
    icon: "userPlus",
    dishes: ["kerala", "biryani", "prawn", "grill", "pizza", "pasta", "dessert"],
    title: ["A table for six", "or more,", "booked today"],
    href: "/restaurants?party=6&available=1",
    cta: "Find tables for 6 today",
    basis: "with a table for 6 or more",
  },
];

/** Minimum table size each occasion needs, for counting restaurants on the server */
export const OCCASION_PARTY: Record<string, number> = { family: 4, group: 6 };
