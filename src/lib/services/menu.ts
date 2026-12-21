import type { MenuItem, MenuItemIngredient, User } from "@prisma/client";
import { NO_PREFS, splitList, type DietType, type DinerPrefs, type DishLite } from "../logic/allergens";

export function toDish(item: MenuItem & { ingredients: MenuItemIngredient[] }): DishLite {
  return {
    id: item.id,
    name: item.name,
    price: item.price,
    course: item.course,
    prepMinutes: item.prepMinutes,
    dietType: item.dietType,
    spiceLevel: item.spiceLevel,
    available: item.available,
    preorderable: item.preorderable,
    ingredientsKnown: item.ingredientsKnown,
    ingredients: item.ingredients.map((i) => ({ name: i.name, allergenTag: i.allergenTag, removable: i.removable })),
  };
}

export function prefsOf(user: User | null): DinerPrefs {
  if (!user) return NO_PREFS;
  return {
    dietType: (["ANY", "VEGETARIAN", "VEGAN"].includes(user.dietType) ? user.dietType : "ANY") as DietType,
    spiceMax: user.spiceMax,
    allergies: splitList(user.allergies),
    dislikes: splitList(user.dislikes),
  };
}

export function hasPrefs(p: DinerPrefs): boolean {
  return p.dietType !== "ANY" || p.spiceMax < 4 || p.allergies.length > 0 || p.dislikes.length > 0;
}
