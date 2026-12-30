const requireSignedIn = require("./requireSignedIn");
const { prepareUserDatabase, runAsUser } = require("../utils/userDatabase");
const { trackChanges } = require("../utils/activityLog");
const { storageGuard } = require("../services/billing/storageGuard");
require("../models/userModels");

// Portfolio routes: any signed-in account, admins included (an admin is a
// user too, with a portfolio of their own besides the admin console). The
// rest of the request runs against the account's own database.
const requireAuth = (req, res, next) =>
  requireSignedIn(req, res, async () => {
    try {
      await prepareUserDatabase(req.session.userId);
    } catch (error) {
      console.error("User database error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to open your data. Please try again."
      });
    }

    // Records successful creates, updates and deletes in the user's log
    trackChanges(req, res);

    // Requests that add data are checked against the plan's storage first
    return storageGuard(req, res, () => runAsUser(req.session.userId, next));
  });

module.exports = requireAuth;
