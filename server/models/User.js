
const mongoose = require("mongoose");
const { DEFAULT_PLAN, PLAN_IDS, SOURCES, STATUSES } = require("../services/billing/plans");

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
    },

    // The subscription plan (services/billing/plans.js). Every account starts
    // on Free. Only the server changes it: the demo button, the creator's
    // switch (controllers/billingController.js) or Stripe's signed webhook
    // (services/billing/stripeBilling.js), which also fills in Stripe's ids.
    subscription: {
      plan: { type: String, enum: PLAN_IDS, default: DEFAULT_PLAN },
      source: { type: String, enum: SOURCES, default: "none" },
      status: { type: String, enum: STATUSES, default: "active" },
      startedAt: { type: Date, default: null },
      providerCustomerId: { type: String, default: null, select: false },
      providerSubscriptionId: { type: String, default: null, select: false },
      // A paid plan's current period, and whether it ends there (canceled)
      currentPeriodEnd: { type: Date, default: null },
      cancelAtPeriodEnd: { type: Boolean, default: false }
    },

    // Made a creator by an admin (controllers/adminController.js): switches
    // plans for free, like the emails in CREATOR_EMAILS
    isCreator: { type: Boolean, default: false },

    // Udovra requests today, against the plan's daily allowance
    // (services/billing/udovraUsage.js). day is the UTC date, "2026-12-30".
    usage: {
      day: { type: String, default: "" },
      udovra: { type: Number, default: 0, min: 0 }
    }
  },
  {
    timestamps: true,
    collection: "users"
  }
);

module.exports = mongoose.model("User", userSchema);
module.exports.ROLES = ROLES;
