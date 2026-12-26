import bcrypt from "bcrypt";
import { prisma } from "./db.js";
import { registerMatch } from "./realtime/hub.js";
import { TEAMS } from "./sim/teams.js";
import { loadCommentaryCache } from "./ai/commentary.js";

// Test logins listed in the README. An admin is only created here, never through signup.
const TEST_USERS = [
  { email: "admin@krikbuzz.test", name: "Demo Admin", role: "admin", password: "admin12345" },
  { email: "fan@krikbuzz.test", name: "Demo Fan", role: "fan", password: "fan12345" },
];

// Makes sure the demo match and the test users exist. Safe to run on every start.
export async function bootstrap() {
  await prisma.match.upsert({
    where: { id: "demo" },
    update: {},
    create: { id: "demo", teamA: TEAMS.A.name, teamB: TEAMS.B.name },
  });
  registerMatch("demo");
  await loadCommentaryCache();

  for (const user of TEST_USERS) {
    const existing = await prisma.user.findUnique({ where: { email: user.email } });
    if (existing) continue;
    await prisma.user.create({
      data: {
        email: user.email,
        name: user.name,
        role: user.role,
        passwordHash: await bcrypt.hash(user.password, 10),
      },
    });
  }
}
