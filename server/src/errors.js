// An error that is safe to show to the user, with an HTTP status and,
// for validation problems, a message per form field.
export class ApiError extends Error {
  constructor(status, message, fields = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fields = fields;
  }
}

// Throws a 400 with field messages if a shared validator found problems.
export function assertValid(fields) {
  if (Object.keys(fields).length) throw new ApiError(400, "Some fields need attention.", fields);
}

export function requireId(value, label) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw new ApiError(400, `${label} must be a positive whole number.`);
  return n;
}
