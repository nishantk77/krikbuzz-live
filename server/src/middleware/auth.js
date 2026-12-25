// Creates the token a user gets after signup or login.
// Reads the "Authorization: Bearer <token>" header and verifies the token.
// Runs after requireAuth. The role is checked on the server, never trusted from the client.


import jwt from "jsonwebtoken";
import { sendError } from "../lib/errors.js";

const JWT_SECRET = process.env.JWT_SECRET;

// user get token after user login or signup
export function signToken(user) {
  return jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, {
    expiresIn: "7d",
  });
}

// Header "Authorization: Bearer <token>" reads and checks token
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const [type, token] = header.split(" ");

  if (type !== "Bearer" || !token) {
    return sendError(res, 401, "UNAUTHORIZED", "Login required");
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = { id: payload.userId, role: payload.role };
    next();
  } catch {
    return sendError(res, 401, "UNAUTHORIZED", "Invalid or expired token");
  }
}


export function requireAdmin(req, res, next) {
  if (req.user.role !== "admin") {
    return sendError(res, 403, "FORBIDDEN", "Admin only");
  }
  next();
}