import { Router } from "express";
import bcrypt from "bcrypt";
import { z } from "zod";
import { prisma } from "../db.js";
import { signToken } from "../middleware/auth.js";
import { sendError, sendValidationError } from "../lib/errors.js";

const router = Router();

const signupSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(6).max(72),
  name: z.string().trim().min(1).max(50),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(1),
});

function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

router.post("/signup", async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendValidationError(res, parsed.error);
  }
  const { email, password, name } = parsed.data;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return sendError(res, 409, "EMAIL_TAKEN", "Email already registered");
  }

  const passwordHash = await bcrypt.hash(password, 10);

  try {
   
    const user = await prisma.user.create({
      data: { email, passwordHash, name },
    });
    return res.status(201).json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    // Do request ek saath aayein toh database ka unique constraint doosri ko rok deta hai.
    if (err.code === "P2002") {
      return sendError(res, 409, "EMAIL_TAKEN", "Email already registered");
    }
    throw err;
  }
});

router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendValidationError(res, parsed.error);
  }
  const { email, password } = parsed.data;

  const user = await prisma.user.findUnique({ where: { email } });
  const ok = user && (await bcrypt.compare(password, user.passwordHash));

  // Email galat ho ya password, jawab ek hi rehta hai.
  if (!ok) {
    return sendError(res, 401, "INVALID_CREDENTIALS", "Wrong email or password");
  }

  return res.json({ token: signToken(user), user: publicUser(user) });
});

export default router;

// The password hash is never sent in a response.
// The role is never taken from the request. Signup always creates a fan.
// If two requests arrive together, the unique constraint in the database stops the second one.
// Same response for a wrong email or a wrong password.