// Local photography (Unsplash licence, see docs/IMAGE_CREDITS.md). Served from /public/images.

const CUISINE_IMAGES: Record<string, string> = {
  kerala: "/images/c-kerala.jpg",
  "south indian": "/images/c-south-indian.jpg",
  "north indian": "/images/c-north-indian.jpg",
  seafood: "/images/c-seafood.jpg",
  chinese: "/images/c-chinese.jpg",
  italian: "/images/c-italian.jpg",
  cafe: "/images/c-cafe.jpg",
  desserts: "/images/c-desserts.jpg",
  continental: "/images/c-continental.jpg",
};

// Cut-out dishes (transparent WebP, built by scripts/build-hero-table.py) for cuisines that have one.
const CUISINE_CUTOUTS: Record<string, string> = {
  kerala: "/images/hero/dish-kerala.webp",
  biryani: "/images/hero/dish-biryani.webp",
  seafood: "/images/hero/dish-prawn.webp",
  italian: "/images/hero/dish-pizza.webp",
  continental: "/images/hero/dish-grill.webp",
  desserts: "/images/hero/dish-dessert.webp",
  cafe: "/images/hero/dish-coffee.webp",
  beverages: "/images/hero/dish-tea.webp",
};

/** A transparent cut-out for the cuisine, or null when only a photo exists. */
export function cuisineCutout(cuisine: string): string | null {
  return CUISINE_CUTOUTS[cuisine.trim().toLowerCase()] ?? null;
}

export function cuisineImage(cuisine: string): string {
  return CUISINE_IMAGES[cuisine.trim().toLowerCase()] ?? "/images/food-spread.jpg";
}

export const HERO_IMAGE = "/images/hero-dining.jpg";
export const AUTH_IMAGE = "/images/interior-warm.jpg";
export const PARTNER_IMAGE = "/images/interior-bar.jpg";
export const PROMO_IMAGE = "/images/food-spread.jpg";
