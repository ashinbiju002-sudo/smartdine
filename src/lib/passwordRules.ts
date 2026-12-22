import { z } from "zod";

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(100)
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), "Password needs at least one letter and one number");
