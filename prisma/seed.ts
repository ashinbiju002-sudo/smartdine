/* SmartDine local demo seed. All data here is fictional, labelled demo data.
 * Crowd observations are SYNTHETIC (synthetic = true) and are shown as such in the UI. */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

import "../src/lib/timezone";

const prisma = new PrismaClient();

type Ing = [name: string, allergen?: string | null, removable?: boolean];
interface DishSpec {
  name: string;
  course: "STARTER" | "MAIN" | "DESSERT" | "BEVERAGE";
  price: number;
  prep: number;
  diet: "VEGAN" | "VEGETARIAN" | "NON_VEG";
  spice: number;
  ingredients: Ing[] | null; // null => restaurant has not provided ingredient data
  desc?: string;
  custom?: string;
}

const d = (
  name: string,
  course: DishSpec["course"],
  price: number,
  prep: number,
  diet: DishSpec["diet"],
  spice: number,
  ingredients: Ing[] | null,
  desc = "",
  custom = "",
): DishSpec => ({ name, course, price, prep, diet, spice, ingredients, desc, custom });

interface RestaurantSpec {
  name: string;
  owner: string;
  status: "APPROVED" | "PENDING";
  description: string;
  cuisines: string;
  area: string;
  address: string;
  priceLevel: number;
  avg: number;
  rating: number;
  ratingCount: number;
  open: string;
  close: string;
  dining: number;
  tax: number;
  service: number;
  popularity: number;
  tables: [string, number][];
  dishes: DishSpec[];
  wait?: number;
}

const RESTAURANTS: RestaurantSpec[] = [
  {
    name: "Malabar Spice House",
    owner: "partner@smartdine.local",
    status: "APPROVED",
    description: "Traditional Kerala and Malabar cooking - sadya favourites, appam and coastal curries.",
    cuisines: "Kerala, South Indian, Seafood",
    area: "Kakkanad",
    address: "Infopark Road, Kakkanad, Kochi",
    priceLevel: 2,
    avg: 450,
    rating: 4.5,
    ratingCount: 212,
    open: "11:30",
    close: "23:00",
    dining: 90,
    tax: 0.05,
    service: 0,
    popularity: 1.0,
    wait: 15,
    tables: [["T1", 2], ["T2", 2], ["T3", 4], ["T4", 4], ["T5", 4], ["T6", 6], ["T7", 8]],
    dishes: [
      d("Banana Chips & Pappadam", "STARTER", 90, 5, "VEGAN", 0, [["Raw banana"], ["Coconut oil"], ["Urad dal"]], "House-fried, lightly salted."),
      d("Chicken 65", "STARTER", 240, 15, "NON_VEG", 3, [["Chicken"], ["Curry leaves"], ["Rice flour"], ["Egg", "egg"]], "", "less spicy"),
      d("Kappa & Fish Curry", "MAIN", 290, 20, "NON_VEG", 3, [["Tapioca"], ["Seer fish", "fish"], ["Kudampuli"], ["Coconut"]], "Tapioca mash with red fish curry."),
      d("Appam with Veg Stew", "MAIN", 220, 15, "VEGAN", 1, [["Rice"], ["Coconut milk"], ["Potato"], ["Carrot"], ["Onion", null, true]], "Lacy appams with mild coconut stew.", "no onion"),
      d("Kerala Veg Meals", "MAIN", 180, 10, "VEGETARIAN", 2, [["Matta rice"], ["Sambar"], ["Avial"], ["Curd", "dairy"], ["Pappadam"]], "Rice with sambar, avial, thoran, curd."),
      d("Malabar Chicken Biryani", "MAIN", 320, 25, "NON_VEG", 2, [["Jeerakasala rice"], ["Chicken"], ["Ghee", "dairy"], ["Cashew", "tree_nut"], ["Fried onion"]], "Dum-cooked with ghee and cashews."),
      d("Prawn Roast", "MAIN", 380, 20, "NON_VEG", 4, [["Prawns", "shellfish"], ["Shallots"], ["Coconut slices"], ["Pepper"]], "Dry roasted, very spicy."),
      d("Kadala Curry & Puttu", "MAIN", 170, 12, "VEGAN", 2, null, "Steamed rice cake with black chickpea curry."),
      d("Palada Payasam", "DESSERT", 120, 5, "VEGETARIAN", 0, [["Rice ada"], ["Milk", "dairy"], ["Sugar"], ["Cardamom"]]),
      d("Elaneer Pudding", "DESSERT", 140, 5, "VEGETARIAN", 0, null, "Tender coconut pudding."),
      d("Fresh Lime Soda", "BEVERAGE", 70, 3, "VEGAN", 0, [["Lime"], ["Soda"], ["Sugar"]]),
    ],
  },
  {
    name: "Coastal Catch",
    owner: "owner.coastal@smartdine.local",
    status: "APPROVED",
    description: "Fresh catch grilled and curried, by the harbour.",
    cuisines: "Seafood, Kerala",
    area: "Fort Kochi",
    address: "Beach Road, Fort Kochi",
    priceLevel: 3,
    avg: 750,
    rating: 4.3,
    ratingCount: 148,
    open: "12:00",
    close: "22:30",
    dining: 90,
    tax: 0.05,
    service: 0.05,
    popularity: 0.9,
    tables: [["C1", 2], ["C2", 2], ["C3", 4], ["C4", 4], ["C5", 6]],
    dishes: [
      d("Calamari Fry", "STARTER", 320, 12, "NON_VEG", 2, [["Squid", "shellfish"], ["Gram flour"], ["Chilli"]]),
      d("Tomato Rasam Shot", "STARTER", 90, 5, "VEGAN", 2, [["Tomato"], ["Tamarind"], ["Pepper"]]),
      d("Grilled Pomfret", "MAIN", 520, 25, "NON_VEG", 2, [["Pomfret", "fish"], ["Lemon"], ["Garlic"], ["Butter", "dairy", true]]),
      d("Meen Pollichathu", "MAIN", 480, 30, "NON_VEG", 3, [["Pearl spot", "fish"], ["Banana leaf"], ["Shallots"], ["Coconut oil"]]),
      d("Crab Roast", "MAIN", 650, 30, "NON_VEG", 4, [["Mud crab", "shellfish"], ["Onion"], ["Pepper"]]),
      d("Veg Coconut Curry & Rice", "MAIN", 260, 15, "VEGAN", 1, [["Rice"], ["Coconut milk"], ["Beans"], ["Carrot"]]),
      d("Caramel Custard", "DESSERT", 150, 5, "VEGETARIAN", 0, [["Milk", "dairy"], ["Egg", "egg"], ["Sugar"]]),
    ],
  },
  {
    name: "Green Leaf Veg Kitchen",
    owner: "owner.greenleaf@smartdine.local",
    status: "APPROVED",
    description: "Pure vegetarian South Indian tiffin and meals. Fast service.",
    cuisines: "South Indian, Kerala",
    area: "Edappally",
    address: "NH 66, near Lulu Mall, Edappally",
    priceLevel: 1,
    avg: 220,
    rating: 4.1,
    ratingCount: 389,
    open: "07:30",
    close: "22:00",
    dining: 60,
    tax: 0.05,
    service: 0,
    popularity: 1.2,
    wait: 5,
    tables: [["G1", 2], ["G2", 2], ["G3", 2], ["G4", 4], ["G5", 4], ["G6", 4], ["G7", 6]],
    dishes: [
      d("Medu Vada (2)", "STARTER", 60, 8, "VEGAN", 1, [["Urad dal"], ["Curry leaves"], ["Pepper"]]),
      d("Paneer Pepper Fry", "STARTER", 180, 12, "VEGETARIAN", 3, [["Paneer", "dairy"], ["Pepper"], ["Capsicum"], ["Onion", null, true]], "", "no onion"),
      d("Masala Dosa", "MAIN", 110, 10, "VEGAN", 1, [["Rice batter"], ["Urad dal"], ["Potato"], ["Onion", null, true]], "", "no onion, extra crisp"),
      d("Ghee Roast Dosa", "MAIN", 140, 10, "VEGETARIAN", 0, [["Rice batter"], ["Ghee", "dairy"]]),
      d("South Indian Thali", "MAIN", 190, 8, "VEGETARIAN", 2, [["Rice"], ["Sambar"], ["Rasam"], ["Curd", "dairy"], ["Poriyal"]]),
      d("Veg Biryani", "MAIN", 200, 20, "VEGETARIAN", 2, [["Basmati rice"], ["Vegetables"], ["Ghee", "dairy"], ["Cashew", "tree_nut"]]),
      d("Lemon Rice", "MAIN", 120, 8, "VEGAN", 1, [["Rice"], ["Lemon"], ["Peanut", "peanut"], ["Curry leaves"]]),
      d("Rava Kesari", "DESSERT", 70, 5, "VEGETARIAN", 0, [["Semolina", "gluten"], ["Ghee", "dairy"], ["Sugar"], ["Cashew", "tree_nut"]]),
      d("Filter Coffee", "BEVERAGE", 40, 3, "VEGETARIAN", 0, [["Coffee"], ["Milk", "dairy"]]),
    ],
  },
  {
    name: "Dragon Wok",
    owner: "owner.dragon@smartdine.local",
    status: "APPROVED",
    description: "Indo-Chinese wok classics and noodles.",
    cuisines: "Chinese",
    area: "MG Road",
    address: "MG Road, Ernakulam",
    priceLevel: 2,
    avg: 400,
    rating: 3.9,
    ratingCount: 96,
    open: "12:00",
    close: "23:00",
    dining: 75,
    tax: 0.05,
    service: 0,
    popularity: 0.8,
    tables: [["D1", 2], ["D2", 4], ["D3", 4], ["D4", 6]],
    dishes: [
      d("Veg Spring Rolls", "STARTER", 160, 12, "VEGAN", 1, [["Cabbage"], ["Carrot"], ["Wheat wrapper", "gluten"], ["Soy sauce", "soy"]]),
      d("Chilli Chicken", "STARTER", 260, 15, "NON_VEG", 3, [["Chicken"], ["Soy sauce", "soy"], ["Corn flour"], ["Egg", "egg"]]),
      d("Hakka Noodles (Veg)", "MAIN", 200, 12, "VEGAN", 1, [["Wheat noodles", "gluten"], ["Vegetables"], ["Soy sauce", "soy"]]),
      d("Schezwan Fried Rice", "MAIN", 230, 12, "VEGETARIAN", 3, null),
      d("Kung Pao Chicken", "MAIN", 320, 18, "NON_VEG", 3, [["Chicken"], ["Peanut", "peanut"], ["Soy sauce", "soy"], ["Dry chilli"]]),
      d("Honey Chilli Potato", "STARTER", 180, 10, "VEGAN", 2, null),
      d("Darsaan with Ice Cream", "DESSERT", 160, 8, "VEGETARIAN", 0, [["Flat noodles", "gluten"], ["Honey"], ["Sesame", "sesame"], ["Ice cream", "dairy"]]),
    ],
  },
  {
    name: "Trattoria Fort",
    owner: "owner.trattoria@smartdine.local",
    status: "APPROVED",
    description: "Wood-fired pizza and fresh pasta in a heritage bungalow.",
    cuisines: "Italian, Continental",
    area: "Fort Kochi",
    address: "Princess Street, Fort Kochi",
    priceLevel: 3,
    avg: 850,
    rating: 4.6,
    ratingCount: 74,
    open: "12:00",
    close: "23:00",
    dining: 105,
    tax: 0.05,
    service: 0.1,
    popularity: 0.7,
    tables: [["F1", 2], ["F2", 2], ["F3", 4], ["F4", 4]],
    dishes: [
      d("Bruschetta al Pomodoro", "STARTER", 280, 10, "VEGAN", 0, [["Sourdough", "gluten"], ["Tomato"], ["Basil"], ["Olive oil"], ["Garlic", null, true]]),
      d("Burrata Salad", "STARTER", 420, 8, "VEGETARIAN", 0, [["Burrata", "dairy"], ["Rocket"], ["Tomato"]]),
      d("Margherita Pizza", "MAIN", 520, 18, "VEGETARIAN", 0, [["Flour", "gluten"], ["Mozzarella", "dairy"], ["Tomato"], ["Basil"]]),
      d("Penne Arrabbiata", "MAIN", 480, 15, "VEGAN", 2, [["Penne", "gluten"], ["Tomato"], ["Chilli"], ["Garlic"]]),
      d("Pesto Linguine", "MAIN", 540, 15, "VEGETARIAN", 0, [["Linguine", "gluten"], ["Basil"], ["Pine nuts", "tree_nut"], ["Parmesan", "dairy"]]),
      d("Prawn Aglio Olio", "MAIN", 640, 15, "NON_VEG", 1, [["Spaghetti", "gluten"], ["Prawns", "shellfish"], ["Garlic"], ["Chilli flakes"]]),
      d("Tiramisu", "DESSERT", 360, 5, "VEGETARIAN", 0, [["Mascarpone", "dairy"], ["Egg", "egg"], ["Ladyfingers", "gluten"], ["Coffee"]]),
    ],
  },
  {
    name: "Bean & Brew Cafe",
    owner: "owner.bean@smartdine.local",
    status: "APPROVED",
    description: "All-day cafe: sandwiches, bowls, bakes and coffee.",
    cuisines: "Cafe, Continental, Desserts",
    area: "Panampilly Nagar",
    address: "Avenue Road, Panampilly Nagar",
    priceLevel: 2,
    avg: 350,
    rating: 4.2,
    ratingCount: 158,
    open: "08:00",
    close: "22:00",
    dining: 60,
    tax: 0.05,
    service: 0,
    popularity: 0.9,
    tables: [["B1", 2], ["B2", 2], ["B3", 2], ["B4", 4], ["B5", 4]],
    dishes: [
      d("Garlic Bread", "STARTER", 150, 8, "VEGETARIAN", 0, [["Bread", "gluten"], ["Butter", "dairy"], ["Garlic"]]),
      d("Grilled Veg Sandwich", "MAIN", 210, 10, "VEGETARIAN", 1, [["Bread", "gluten"], ["Cheese", "dairy", true], ["Vegetables"]], "", "no cheese"),
      d("Chicken Pesto Panini", "MAIN", 280, 12, "NON_VEG", 0, [["Ciabatta", "gluten"], ["Chicken"], ["Pesto", "tree_nut"], ["Cheese", "dairy"]]),
      d("Quinoa Buddha Bowl", "MAIN", 320, 10, "VEGAN", 1, [["Quinoa"], ["Chickpeas"], ["Avocado"], ["Tahini", "sesame"]]),
      d("Brownie with Ice Cream", "DESSERT", 190, 5, "VEGETARIAN", 0, [["Chocolate"], ["Flour", "gluten"], ["Egg", "egg"], ["Ice cream", "dairy"], ["Walnut", "tree_nut"]]),
      d("Cold Brew", "BEVERAGE", 160, 3, "VEGAN", 0, [["Coffee"], ["Water"]]),
    ],
  },
  {
    name: "Biryani Junction",
    owner: "partner2@smartdine.local",
    status: "PENDING",
    description: "Thalassery and Hyderabadi biryanis. (Pending admin approval - demo of the onboarding flow.)",
    cuisines: "Kerala, North Indian",
    area: "Kakkanad",
    address: "Seaport-Airport Road, Kakkanad",
    priceLevel: 2,
    avg: 380,
    rating: 0,
    ratingCount: 0,
    open: "12:00",
    close: "23:00",
    dining: 75,
    tax: 0.05,
    service: 0,
    popularity: 0.8,
    tables: [["J1", 4], ["J2", 4], ["J3", 6]],
    dishes: [
      d("Thalassery Chicken Biryani", "MAIN", 280, 20, "NON_VEG", 2, null),
      d("Hyderabadi Veg Biryani", "MAIN", 230, 20, "VEGETARIAN", 2, null),
    ],
  },
];

/** Deterministic PRNG so the synthetic data is reproducible. */
// Local photos in public/images (Unsplash licence, see docs/IMAGE_CREDITS.md).
const IMAGES: Record<string, string> = {
  "Malabar Spice House": "/images/r-malabar.jpg",
  "Coastal Catch": "/images/r-coastal.jpg",
  "Green Leaf Veg Kitchen": "/images/r-greenleaf.jpg",
  "Dragon Wok": "/images/r-dragon.jpg",
  "Trattoria Fort": "/images/r-trattoria.jpg",
  "Bean & Brew Cafe": "/images/r-bean.jpg",
  "Biryani Junction": "/images/r-biryani.jpg",
};

/** Window row (y=0) for 2-seaters, main hall rows for 4s, a back row for 6+, with a 1-cell aisle. */
function floorPosition(tables: [string, number][], index: number): { zone: string; x: number; y: number } {
  const [, cap] = tables[index];
  const group = cap <= 2 ? 0 : cap <= 4 ? 1 : 2;
  const zone = ["Window", "Main hall", "Family"][group];
  const peers = tables.map(([, c], i) => ({ c, i })).filter(({ c }) => (c <= 2 ? 0 : c <= 4 ? 1 : 2) === group);
  const n = peers.findIndex((p) => p.i === index);
  const rowBase = [0, 2, 4][group];
  const x = (n % 3) * 2; // 0, 2, 4 -> leaves an aisle cell between tables
  return { zone, x, y: rowBase + Math.floor(n / 3) };
}

const REVIEW_TEXTS: [number, string][] = [
  [5, "Lovely food and the table was ready the moment we arrived."],
  [5, "Pre-ordered the mains and they came out within minutes of sitting down."],
  [4, "Great flavours, a little loud on a Friday night."],
  [4, "Good value for the quality. Service was quick."],
  [5, "Our go-to place for family dinners now."],
  [3, "Food was good, but we waited a while for dessert."],
  [4, "Friendly staff, they handled our allergy note well."],
  [2, "Booking was smooth but the dish was too salty this time."],
];
const REPLY_TEXTS = [
  "Thank you for dining with us - see you again soon!",
  "Thanks for the kind words. We've shared this with the kitchen team.",
  "Sorry about that - we've raised it with the chef. Please let us make it up to you next visit.",
];

function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hm(h: number, m = 0) {
  return h * 60 + m;
}

function at(dayOffset: number, minutes: number): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, Math.floor(minutes / 60), minutes % 60);
}

async function main() {
  // This script starts by deleting everything, so it only ever runs on an empty database.
  if ((await prisma.user.count()) > 0 || (await prisma.restaurant.count()) > 0) {
    console.log("The database already has data, so nothing was changed. Seeding is only for a new, empty database.");
    return;
  }
  console.log("Loading demo data...");
  // Order matters for foreign keys.
  await prisma.$transaction([
    prisma.checkInEvent.deleteMany(),
    prisma.activityLog.deleteMany(),
    prisma.favorite.deleteMany(),
    prisma.aiInteraction.deleteMany(),
    prisma.notification.deleteMany(),
    prisma.report.deleteMany(),
    prisma.review.deleteMany(),
    prisma.cancellationOffer.deleteMany(),
    prisma.dealClaim.deleteMany(),
    prisma.surplusDeal.deleteMany(),
    prisma.crowdObservation.deleteMany(),
    prisma.servingTask.deleteMany(),
    prisma.orderItem.deleteMany(),
    prisma.order.deleteMany(),
    prisma.groupMember.deleteMany(),
    prisma.groupSession.deleteMany(),
    prisma.waitlistEntry.deleteMany(),
    prisma.reservation.deleteMany(),
    prisma.menuItemIngredient.deleteMany(),
    prisma.menuItem.deleteMany(),
    prisma.menuCategory.deleteMany(),
    prisma.restaurantTable.deleteMany(),
    prisma.restaurant.deleteMany(),
    prisma.session.deleteMany(),
    prisma.user.deleteMany(),
    prisma.setting.deleteMany(),
  ]);

  const hash = (p: string) => bcrypt.hashSync(p, 10);
  const partnerHash = hash("Partner@123");
  const customerHash = hash("Customer@123");

  await prisma.user.create({ data: { email: "admin@smartdine.local", name: "Platform Admin", role: "ADMIN", passwordHash: hash("Admin@123") } });
  const owners = new Map<string, string>();
  for (const email of [...new Set(RESTAURANTS.map((r) => r.owner))]) {
    const name = email.startsWith("partner@") ? "Demo Partner" : email.startsWith("partner2") ? "New Partner" : `Owner ${email.split("@")[0].split(".")[1] ?? ""}`;
    const u = await prisma.user.create({ data: { email, name, role: "PARTNER", passwordHash: partnerHash, phone: "+91 90000 00001" } });
    owners.set(email, u.id);
  }
  const customer = await prisma.user.create({
    data: {
      email: "customer@smartdine.local",
      name: "Demo Customer",
      role: "CUSTOMER",
      passwordHash: customerHash,
      phone: "+91 90000 00010",
      dietType: "ANY",
      spiceMax: 3,
      allergies: "peanut",
      dislikes: "mushroom",
    },
  });
  const others = [];
  for (const [email, name, diet] of [
    ["anu@smartdine.local", "Anu Thomas", "VEGETARIAN"],
    ["rahul@smartdine.local", "Rahul Menon", "ANY"],
    ["meera@smartdine.local", "Meera Nair", "VEGAN"],
  ] as const) {
    others.push(await prisma.user.create({ data: { email, name, role: "CUSTOMER", passwordHash: customerHash, dietType: diet } }));
  }
  const [anu, rahul, meera] = others;

  await prisma.setting.create({
    data: { key: "cuisines", value: "Kerala, South Indian, North Indian, Seafood, Chinese, Italian, Continental, Cafe, Desserts" },
  });

  const rand = mulberry32(20261215);
  const now = new Date();
  const restaurantIds = new Map<string, { id: string; tables: Map<string, string> }>();

  for (const spec of RESTAURANTS) {
    const r = await prisma.restaurant.create({
      data: {
        ownerId: owners.get(spec.owner)!,
        name: spec.name,
        description: spec.description,
        cuisines: spec.cuisines,
        area: spec.area,
        address: spec.address,
        priceLevel: spec.priceLevel,
        avgCostPerPerson: spec.avg,
        rating: spec.rating,
        ratingCount: spec.ratingCount,
        openTime: spec.open,
        closeTime: spec.close,
        diningMinutes: spec.dining,
        taxRate: spec.tax,
        serviceRate: spec.service,
        status: spec.status,
        walkInWaitMin: spec.wait ?? null,
        walkInWaitAt: spec.wait != null ? new Date(now.getTime() - 20 * 60_000) : null,
        imageUrl: IMAGES[spec.name] ?? "",
        createdAt: new Date(now.getTime() - (spec.status === "APPROVED" ? 120 : 2) * 86_400_000),
      },
    });
    const tables = new Map<string, string>();
    for (const [i, [label, capacity]] of spec.tables.entries()) {
      // Floor plan: small tables along the window row, larger ones in the main hall below.
      const pos = floorPosition(spec.tables, i);
      const t = await prisma.restaurantTable.create({ data: { restaurantId: r.id, label, capacity, zone: pos.zone, posX: pos.x, posY: pos.y } });
      tables.set(label, t.id);
    }
    restaurantIds.set(spec.name, { id: r.id, tables });

    const categories = new Map<string, string>();
    for (const [i, course] of ["STARTER", "MAIN", "DESSERT", "BEVERAGE"].entries()) {
      if (!spec.dishes.some((x) => x.course === course)) continue;
      const label = { STARTER: "Starters", MAIN: "Mains", DESSERT: "Desserts", BEVERAGE: "Beverages" }[course]!;
      const c = await prisma.menuCategory.create({ data: { restaurantId: r.id, name: label, sortOrder: i } });
      categories.set(course, c.id);
    }
    for (const dish of spec.dishes) {
      await prisma.menuItem.create({
        data: {
          restaurantId: r.id,
          categoryId: categories.get(dish.course),
          name: dish.name,
          description: dish.desc ?? "",
          price: dish.price,
          course: dish.course,
          prepMinutes: dish.prep,
          dietType: dish.diet,
          spiceLevel: dish.spice,
          ingredientsKnown: dish.ingredients !== null,
          customizations: dish.custom ?? "",
          ingredients: dish.ingredients
            ? { create: dish.ingredients.map(([name, tag, removable]) => ({ name, allergenTag: tag ?? null, removable: Boolean(removable) })) }
            : undefined,
        },
      });
    }

    // Synthetic crowd history: 8 weeks of hourly guest counts with lunch and dinner peaks.
    if (spec.status === "APPROVED") {
      const seats = spec.tables.reduce((s, [, c]) => s + c, 0);
      const openH = Math.floor(hm(...(spec.open.split(":").map(Number) as [number, number])) / 60);
      const closeH = Math.floor(hm(...(spec.close.split(":").map(Number) as [number, number])) / 60);
      const rows = [];
      for (let day = 56; day >= 1; day--) {
        const date = at(-day, 0);
        const weekday = date.getDay();
        const weekend = weekday === 0 || weekday === 5 || weekday === 6 ? 1.3 : 1;
        for (let h = openH; h < closeH; h++) {
          const lunch = Math.exp(-((h - 13) ** 2) / 2);
          const dinner = Math.exp(-((h - 20) ** 2) / 3);
          const base = 0.15 + 0.55 * lunch + 0.75 * dinner;
          const noise = 0.8 + rand() * 0.4;
          const guests = Math.min(seats, Math.round(seats * base * weekend * spec.popularity * noise));
          rows.push({ restaurantId: r.id, date, weekday, hour: h, guests, synthetic: true });
        }
      }
      await prisma.crowdObservation.createMany({ data: rows });
    }
  }

  const malabar = restaurantIds.get("Malabar Spice House")!;
  const green = restaurantIds.get("Green Leaf Veg Kitchen")!;
  const bean = restaurantIds.get("Bean & Brew Cafe")!;
  const trattoria = restaurantIds.get("Trattoria Fort")!;

  // Reservations. Tomorrow's are always in the future; today's are added only if still ahead.
  const reserve = async (
    restaurant: { id: string; tables: Map<string, string> },
    table: string,
    customerId: string,
    dayOffset: number,
    minutes: number,
    party: number,
    dining: number,
    status = "CONFIRMED",
  ) => {
    const startAt = at(dayOffset, minutes);
    if (status === "CONFIRMED" && startAt <= now) return null;
    return prisma.reservation.create({
      data: {
        restaurantId: restaurant.id,
        tableId: restaurant.tables.get(table)!,
        customerId,
        startAt,
        endAt: new Date(startAt.getTime() + dining * 60_000),
        partySize: party,
        status,
      },
    });
  };

  const mine = await reserve(malabar, "T3", customer.id, 1, hm(19, 30), 3, 90);
  await reserve(malabar, "T1", rahul.id, 1, hm(19, 30), 2, 90);
  await reserve(malabar, "T2", anu.id, 1, hm(20, 0), 2, 90);
  await reserve(malabar, "T6", meera.id, 1, hm(20, 0), 5, 90);
  await reserve(malabar, "T4", rahul.id, 0, hm(20, 0), 4, 90);
  await reserve(malabar, "T5", anu.id, 0, hm(21, 0), 3, 90);
  await reserve(trattoria, "F3", anu.id, 1, hm(20, 0), 4, 105);
  await reserve(green, "G4", meera.id, 1, hm(13, 0), 3, 60);
  await reserve(malabar, "T3", customer.id, -3, hm(20, 0), 2, 90, "COMPLETED");
  await reserve(green, "G1", customer.id, -6, hm(13, 0), 2, 60, "COMPLETED");
  const coastal = restaurantIds.get("Coastal Catch")!;
  await reserve(coastal, "C3", customer.id, -12, hm(20, 0), 3, 90, "COMPLETED");
  await reserve(restaurantIds.get("Dragon Wok")!, "D2", customer.id, -24, hm(19, 30), 4, 75, "COMPLETED");
  await reserve(malabar, "T1", customer.id, -38, hm(13, 0), 2, 90, "COMPLETED");
  await reserve(trattoria, "F1", customer.id, -50, hm(20, 0), 2, 105, "CANCELLED");

  // ---------------------------------------------------------------------------
  // 90 days of deterministic history (more diners, past bookings, pre-orders,
  // reviews with replies). Feeds partner/admin analytics, peak-hour heatmaps,
  // repeat-guest rates and recommendations. All of it is clearly demo data.
  // ---------------------------------------------------------------------------
  const DAY = 86_400_000;
  const regulars = [];
  for (const [i, [email, name, diet]] of ([
    ["arjun@smartdine.local", "Arjun Pillai", "ANY"],
    ["fathima@smartdine.local", "Fathima Rasheed", "ANY"],
    ["nikhil@smartdine.local", "Nikhil Varghese", "ANY"],
    ["sneha@smartdine.local", "Sneha Iyer", "VEGETARIAN"],
    ["joseph@smartdine.local", "Joseph Kurian", "ANY"],
    ["lakshmi@smartdine.local", "Lakshmi Das", "VEGETARIAN"],
    ["vivek@smartdine.local", "Vivek Shenoy", "ANY"],
    ["ayesha@smartdine.local", "Ayesha Khan", "ANY"],
  ] as const).entries()) {
    regulars.push(
      await prisma.user.create({
        data: { email, name, role: "CUSTOMER", passwordHash: customerHash, dietType: diet, createdAt: new Date(now.getTime() - (110 - i * 12) * DAY) },
      }),
    );
  }
  const diners = [anu, rahul, meera, ...regulars];
  // Occasional diners (one or two visits each) so repeat-guest rates are realistic.
  const FIRST = ["Aditya", "Bincy", "Chris", "Deepa", "Eldho", "Farah", "Gokul", "Hima", "Irfan", "Jaya", "Kiran", "Leena", "Manu", "Neha", "Omar", "Priya", "Rohan", "Sara", "Tara", "Unni"];
  const LAST = ["Mathew", "Nair", "Joseph", "Menon", "Pillai", "Varma", "Ali", "George", "Kumar", "Thomas"];
  const occasional = [];
  for (let i = 0; i < 200; i++) {
    const first = FIRST[i % FIRST.length];
    const last = LAST[(i * 7) % LAST.length];
    occasional.push(
      await prisma.user.create({
        data: {
          email: `${first.toLowerCase()}.${last.toLowerCase()}${i}@example.com`,
          name: `${first} ${last}`,
          role: "CUSTOMER",
          passwordHash: customerHash,
          createdAt: new Date(now.getTime() - (100 - Math.floor(i * 0.48)) * DAY),
        },
      }),
    );
  }
  // Taken table-sittings (explicit bookings above), so history never double-books a table.
  const taken = new Set<string>([
    `${malabar.id}|T3|-3|D`, `${green.id}|G1|-6|L`, `${coastal.id}|C3|-12|D`, `${malabar.id}|T1|-38|L`, `${trattoria.id}|F1|-50|D`,
  ]);
  const reviewed = new Set<string>([`${malabar.id}|${customer.id}`]);
  let historyCount = 0;
  for (const spec of RESTAURANTS.filter((s) => s.status === "APPROVED")) {
    const rid = restaurantIds.get(spec.name)!;
    const owner = owners.get(spec.owner)!;
    const menu = await prisma.menuItem.findMany({ where: { restaurantId: rid.id }, select: { id: true, price: true, course: true, prepMinutes: true } });
    const openMin = hm(...(spec.open.split(":").map(Number) as [number, number]));
    const closeMin = hm(...(spec.close.split(":").map(Number) as [number, number]));
    const lunchTimes = [hm(12, 30), hm(13, 0), hm(13, 30)].filter((m) => m >= openMin && m + spec.dining <= closeMin);
    const dinnerTimes = [hm(19, 0), hm(19, 30), hm(20, 0), hm(20, 30), hm(21, 0)].filter((m) => m >= openMin && m + spec.dining <= closeMin);
    const morningTimes = openMin <= hm(9, 0) ? [hm(9, 0), hm(10, 0)] : [];
    for (let day = -90; day <= -1; day++) {
      const weekday = at(day, 0).getDay();
      const weekend = weekday === 0 || weekday === 5 || weekday === 6 ? 1.45 : 1;
      const growth = 0.75 + 0.35 * ((day + 90) / 90); // the platform gets busier over the quarter
      for (const [label, capacity] of spec.tables) {
        for (const [sitting, times, base] of [["M", morningTimes, 0.12], ["L", lunchTimes, 0.16], ["D", dinnerTimes, 0.24]] as const) {
          if (!times.length) continue;
          const key = `${rid.id}|${label}|${day}|${sitting}`;
          if (taken.has(key) || rand() > base * spec.popularity * weekend * growth) continue;
          taken.add(key);
          const minutes = times[Math.floor(rand() * times.length)];
          const party = Math.max(1, Math.min(capacity, capacity - Math.floor(rand() * 2)));
          const roll = rand();
          const status = roll < 0.07 ? "CANCELLED" : roll < 0.1 ? "NO_SHOW" : "COMPLETED";
          // Skewed pick so some diners are regulars (drives the repeat-guest rate).
          const guest =
            rand() < 0.45 ? diners[Math.floor(rand() ** 1.7 * diners.length)] : occasional[Math.floor(rand() * occasional.length)];
          const startAt = at(day, minutes);
          const bookedAt = new Date(startAt.getTime() - (2 + Math.floor(rand() * 70)) * 3600_000);
          const res = await prisma.reservation.create({
            data: {
              restaurantId: rid.id,
              tableId: rid.tables.get(label)!,
              customerId: guest.id,
              startAt,
              endAt: new Date(startAt.getTime() + spec.dining * 60_000),
              partySize: party,
              status,
              source: rand() < 0.12 ? "AUTOPILOT" : "DIRECT",
              createdAt: bookedAt,
            },
          });
          historyCount++;
          if (status === "COMPLETED" && rand() < 0.5 && menu.length) {
            const picks = new Map<string, { price: number; qty: number }>();
            const lines = 2 + Math.floor(rand() * 3);
            for (let k = 0; k < lines; k++) {
              const m = menu[Math.floor(rand() ** 1.4 * menu.length)];
              const cur = picks.get(m.id);
              picks.set(m.id, { price: m.price, qty: (cur?.qty ?? 0) + Math.max(1, Math.round(party / lines)) });
            }
            const subtotal = [...picks.values()].reduce((s, p) => s + p.price * p.qty, 0);
            const tax = Math.round(subtotal * spec.tax);
            await prisma.order.create({
              data: {
                customerId: guest.id,
                restaurantId: rid.id,
                reservationId: res.id,
                subtotal,
                tax,
                service: Math.round(subtotal * spec.service),
                total: subtotal + tax + Math.round(subtotal * spec.service),
                status: "SERVED",
                targetServeAt: new Date(startAt.getTime() + 10 * 60_000),
                createdAt: new Date(bookedAt.getTime() + 10 * 60_000),
                items: { create: [...picks.entries()].map(([menuItemId, p]) => ({ menuItemId, quantity: p.qty, unitPrice: p.price })) },
              },
            });
          }
          const rk = `${rid.id}|${guest.id}`;
          if (status === "COMPLETED" && !reviewed.has(rk) && rand() < 0.22) {
            reviewed.add(rk);
            const [rating, comment] = REVIEW_TEXTS[Math.floor(rand() * REVIEW_TEXTS.length)];
            const createdAt = new Date(startAt.getTime() + 20 * 3600_000);
            const replied = rand() < 0.55;
            await prisma.review.create({
              data: {
                restaurantId: rid.id,
                customerId: guest.id,
                rating,
                comment,
                createdAt,
                reply: replied ? REPLY_TEXTS[rating <= 3 ? 2 : Math.floor(rand() * 2)] : null,
                repliedAt: replied ? new Date(createdAt.getTime() + 5 * 3600_000) : null,
              },
            });
            if (replied) {
              await prisma.activityLog.create({
                data: { actorId: owner, action: "REVIEW_REPLY", entity: "Review", detail: `Replied to a ${rating}-star review`, createdAt: new Date(createdAt.getTime() + 5 * 3600_000) },
              });
            }
          }
        }
      }
    }
  }
  console.log(`  History: ${historyCount} past reservations`);

  // Favourites + platform activity
  await prisma.favorite.createMany({
    data: [
      { userId: customer.id, restaurantId: malabar.id },
      { userId: customer.id, restaurantId: coastal.id },
      { userId: anu.id, restaurantId: green.id },
      { userId: meera.id, restaurantId: green.id },
    ],
  });
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: "admin@smartdine.local" } });
  for (const spec of RESTAURANTS) {
    const rid = restaurantIds.get(spec.name)!;
    await prisma.activityLog.create({
      data: { actorId: owners.get(spec.owner)!, action: "RESTAURANT_SUBMITTED", entity: "Restaurant", entityId: rid.id, detail: spec.name, createdAt: new Date(now.getTime() - (spec.status === "APPROVED" ? 120 : 2) * DAY) },
    });
    if (spec.status === "APPROVED") {
      await prisma.activityLog.create({
        data: { actorId: admin.id, action: "RESTAURANT_STATUS", entity: "Restaurant", entityId: rid.id, detail: `${spec.name}: PENDING → APPROVED`, createdAt: new Date(now.getTime() - 118 * DAY) },
      });
    }
  }
  for (const u of regulars) {
    await prisma.activityLog.create({ data: { actorId: u.id, action: "AUTH_REGISTER", entity: "User", entityId: u.id, detail: "customer account created", createdAt: u.createdAt } });
  }

  await prisma.review.create({
    data: { restaurantId: malabar.id, customerId: customer.id, rating: 5, comment: "Appam and stew were excellent; prompt service." },
  });

  // Virtual queue at Malabar (shows cancellation recovery when a booking is cancelled).
  await prisma.waitlistEntry.create({
    data: { restaurantId: malabar.id, customerId: rahul.id, partySize: 2, preferredAt: at(1, hm(19, 30)), createdAt: new Date(now.getTime() - 25 * 60_000) },
  });
  await prisma.waitlistEntry.create({
    data: { restaurantId: malabar.id, customerId: meera.id, partySize: 4, preferredAt: at(1, hm(19, 30)), createdAt: new Date(now.getTime() - 15 * 60_000) },
  });

  // A pre-order on the demo customer's booking, with its serving plan.
  if (mine) {
    const appam = await prisma.menuItem.findFirstOrThrow({ where: { restaurantId: malabar.id, name: "Appam with Veg Stew" } });
    const chips = await prisma.menuItem.findFirstOrThrow({ where: { restaurantId: malabar.id, name: "Banana Chips & Pappadam" } });
    const payasam = await prisma.menuItem.findFirstOrThrow({ where: { restaurantId: malabar.id, name: "Palada Payasam" } });
    const serve = new Date(mine.startAt.getTime() + 10 * 60_000);
    const subtotal = appam.price * 3 + chips.price + payasam.price * 2;
    const tax = Math.round(subtotal * 0.05);
    await prisma.order.create({
      data: {
        customerId: customer.id,
        restaurantId: malabar.id,
        reservationId: mine.id,
        subtotal,
        tax,
        total: subtotal + tax,
        targetServeAt: serve,
        items: {
          create: [
            { menuItemId: chips.id, quantity: 1, unitPrice: chips.price },
            { menuItemId: appam.id, quantity: 3, unitPrice: appam.price, customization: "no onion" },
            { menuItemId: payasam.id, quantity: 2, unitPrice: payasam.price },
          ],
        },
        servingTasks: {
          create: [
            { course: "STARTER", label: chips.name, prepMinutes: chips.prepMinutes, targetServeAt: serve, suggestedStartAt: new Date(serve.getTime() - chips.prepMinutes * 60_000) },
            { course: "MAIN", label: `3 x ${appam.name}`, prepMinutes: appam.prepMinutes, targetServeAt: new Date(serve.getTime() + 15 * 60_000), suggestedStartAt: new Date(serve.getTime() + (15 - appam.prepMinutes) * 60_000) },
            { course: "DESSERT", label: `2 x ${payasam.name}`, prepMinutes: payasam.prepMinutes, targetServeAt: new Date(serve.getTime() + 40 * 60_000), suggestedStartAt: new Date(serve.getTime() + (40 - payasam.prepMinutes) * 60_000) },
          ],
        },
      },
    });
  }

  // Group dining demo
  const appamId = (await prisma.menuItem.findFirstOrThrow({ where: { restaurantId: malabar.id, name: "Appam with Veg Stew" } })).id;
  const biryaniId = (await prisma.menuItem.findFirstOrThrow({ where: { restaurantId: malabar.id, name: "Malabar Chicken Biryani" } })).id;
  const mealsId = (await prisma.menuItem.findFirstOrThrow({ where: { restaurantId: malabar.id, name: "Kerala Veg Meals" } })).id;
  await prisma.groupSession.create({
    data: {
      code: "FRDAY7",
      organizerId: customer.id,
      restaurantId: malabar.id,
      title: "Friday team dinner",
      members: {
        create: [
          { userId: customer.id, displayName: customer.name, selections: JSON.stringify([{ menuItemId: biryaniId, quantity: 1 }]), submitted: true },
          { userId: anu.id, displayName: anu.name, selections: JSON.stringify([{ menuItemId: mealsId, quantity: 1 }]), submitted: true, notes: "Veg only please" },
          { userId: meera.id, displayName: meera.name, selections: JSON.stringify([{ menuItemId: appamId, quantity: 2 }]), submitted: false },
        ],
      },
    },
  });

  // Surplus deals (pickup windows relative to now so they are live in the demo)
  const soon = new Date(now.getTime() + 30 * 60_000);
  const later = new Date(now.getTime() + 3 * 3600_000);
  await prisma.surplusDeal.create({
    data: {
      restaurantId: green.id,
      title: "Veg Biryani portion",
      description: "Freshly made today; packed for takeaway.",
      originalPrice: 200,
      dealPrice: 90,
      quantity: 6,
      claimed: 2,
      pickupStart: soon,
      pickupEnd: later,
      expiresAt: later,
      safetyConfirmed: true,
      dietType: "VEGETARIAN",
      portionGrams: 350,
      imageUrl: "/images/r-biryani.jpg",
    },
  });
  await prisma.surplusDeal.create({
    data: {
      restaurantId: bean.id,
      title: "Bakery box (3 assorted bakes)",
      description: "Today's croissants, muffins and brownies.",
      originalPrice: 300,
      dealPrice: 120,
      quantity: 5,
      pickupStart: soon,
      pickupEnd: later,
      expiresAt: later,
      safetyConfirmed: true,
      dietType: "VEGETARIAN",
      portionGrams: 250,
      imageUrl: "/images/c-desserts.jpg",
    },
  });

  await prisma.notification.create({
    data: {
      userId: customer.id,
      type: "BOOKING",
      title: "Welcome to SmartDine",
      body: "Demo data loaded: you have a booking with a pre-order at Malabar Spice House and a group dinner in progress.",
      link: "/dashboard",
    },
  });

  console.log("Seed complete.");
  console.log("  Customer: customer@smartdine.local / Customer@123");
  console.log("  Partner:  partner@smartdine.local / Partner@123 (Malabar Spice House)");
  console.log("  Partner:  partner2@smartdine.local / Partner@123 (pending approval)");
  console.log("  Admin:    admin@smartdine.local / Admin@123");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
