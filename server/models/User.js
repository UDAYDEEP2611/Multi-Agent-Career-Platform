
const mongoose = require("mongoose");

const ROLES = ["user", "admin"];

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      minlength: 3,
      maxlength: 30,
      match: /^[a-z0-9_]+$/
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },

    passwordHash: {
      type: String,
      default: null,
      select: false
    },

    googleId: {
      type: String,
      unique: true,
      sparse: true
    },

    // The 4-digit PIN that, with the password, opens the locked pages
    // (services/auth/pinRules.js); bcrypt-hashed. Wrong PINs in a row are
    // counted, and the PIN is refused until pinLockedUntil after too many.
    pinHash: { type: String, default: null, select: false },
    pinFailures: { type: Number, default: 0, select: false },
    pinLockedUntil: { type: Date, default: null, select: false },

    authProviders: {
      type: [String],
      enum: ["local", "google"],
      default: []
    },

    isEmailVerified: {
      type: Boolean,
      default: false
    },

    // The latest few password reset links (SHA-256 of each token), so an
    // earlier email still works after the user asks again
    resetPasswordTokens: {
      type: [{ _id: false, hash: String, expiresAt: Date }],
      default: [],
      select: false
    },

    passwordChangedAt: {
      type: Date,
      default: null
    },

    lastLoginAt: {
      type: Date,
      default: null
    },

    // "admin" can open the Admin page (see middleware/requireAdmin.js)
    role: {
      type: String,
      enum: ROLES,
      default: "user"
    },

    // Disabled accounts can't sign in, and their sessions stop working
    isDisabled: {
      type: Boolean,
      default: false
    },

    // A guest account has no password and is deleted, with all its data,
    // at expiresAt or when it signs out (see utils/guestAccounts.js)
    isGuest: {
      type: Boolean,
      default: false
    },

    expiresAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    collection: "users"
  }
);

module.exports = mongoose.model("User", userSchema);
module.exports.ROLES = ROLES;
