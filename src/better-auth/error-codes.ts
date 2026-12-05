/**
 * Error codes shared by the better-auth server and client plugins (`error.code` on the client).
 *
 * @module
 */

export const PERMISSIONS_ERROR_CODES = {
  PERMISSIONS_FORBIDDEN: {
    code: "PERMISSIONS_FORBIDDEN",
    message: "You are not allowed to manage permissions",
  },
  PERMISSIONS_UNKNOWN_PERMISSION: {
    code: "PERMISSIONS_UNKNOWN_PERMISSION",
    message: "Unknown permission",
  },
  PERMISSIONS_UNKNOWN_ROLE: { code: "PERMISSIONS_UNKNOWN_ROLE", message: "Unknown role" },
  PERMISSIONS_INVALID_INPUT: { code: "PERMISSIONS_INVALID_INPUT", message: "Invalid input" },
  PERMISSIONS_NOT_FOUND: { code: "PERMISSIONS_NOT_FOUND", message: "Not found" },
  PERMISSIONS_READONLY: { code: "PERMISSIONS_READONLY", message: "Permissions are read-only" },
  PERMISSIONS_NO_SUBJECT: { code: "PERMISSIONS_NO_SUBJECT", message: "No subject" },
  PERMISSIONS_INVALID_RELATION: {
    code: "PERMISSIONS_INVALID_RELATION",
    message: "Invalid relation (not in the catalog's relation schema)",
  },
} as const;
