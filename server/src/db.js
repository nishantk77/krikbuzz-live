import { PrismaClient } from "@prisma/client";

// One PrismaClient for the whole server, so connections are reused.
export const prisma = new PrismaClient();
