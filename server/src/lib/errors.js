// Every error response has the same shape: { error: { code, message } }
// Turns Zod issues into a short list: which field, what is wrong.

export function sendError(res, status, code, message, details) {
  const error = { code, message };
  if (details) error.details = details;
  return res.status(status).json({ error });
}

export function sendValidationError(res, zodError) {
  const details = zodError.issues.map((issue) => ({
    field: issue.path.join("."),
    message: issue.message,
  }));
  return sendError(res, 400, "VALIDATION_ERROR", "Invalid input", details);
}