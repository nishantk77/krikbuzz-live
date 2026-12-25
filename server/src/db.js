// One PrismaClient for the whole server, so connections are reused.

import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();