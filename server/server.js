require("dotenv").config();

const connectDB = require("./config/db");
const createApp = require("./app");
const { startAtsReviewer } = require("./a2a/atsReviewerAgent");
const { startDesigner } = require("./a2a/designerAgent");
const { startGuestSweep } = require("./utils/guestAccounts");

// Render gives the service its own address
process.env.CLIENT_URL ||= process.env.RENDER_EXTERNAL_URL;

// Validate required environment variables
const requiredEnv = [
  "MONGODB_URI",
  "CLIENT_URL",
  "SESSION_SECRET"
];

// Private data is encrypted with it (services/security/fieldCrypto.js)
if (process.env.NODE_ENV === "production") requiredEnv.push("DATA_ENCRYPTION_KEY");

for (const key of requiredEnv) {
  if (!process.env[key]) {
    console.error(`Missing environment variable: ${key}`);
    process.exit(1);
  }
}

// A malformed key stops the server now, not on the first save
try {
  require("./services/security/fieldCrypto").keyRing();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const PORT = process.env.PORT || 5050;
const app = createApp();

// Connect MongoDB before starting the server
async function startServer() {
  try {
    await connectDB();

    // Guest accounts past their time are deleted, now and every 15 minutes
    startGuestSweep();

    app.listen(PORT, () => {
      console.log("-----------------------------------");
      console.log("AgenticAgentPortfolioSystem");
      console.log("MongoDB Connected Successfully");
      console.log(`Server: http://localhost:${PORT}`);
      console.log(`Health: http://localhost:${PORT}/api/health`);
      console.log("-----------------------------------");
    });

    // Private data saved before encryption (or with an old key) is
    // encrypted in the background; set ENCRYPT_ON_START=false to skip.
    // Same as npm run encrypt-data, for hosts without a shell.
    if (process.env.ENCRYPT_ON_START !== "false") {
      setTimeout(() => {
        const { encryptAllUserData } = require("./services/security/encryptExisting");
        encryptAllUserData()
          .then((totals) => {
            if (Object.keys(totals).length) console.log(`Encrypted older private data: ${JSON.stringify(totals)}`);
          })
          .catch((error) => console.error("Encrypting older private data failed:", error.message));
      }, 5000).unref();
    }

    // The ATS Reviewer agent runs on its own port and is reached over A2A,
    // like any separate agent; run it alone with npm run agent:reviewer
    if (process.env.START_A2A_REVIEWER !== "false") {
      startAtsReviewer()
        .then((reviewer) => console.log(`ATS Reviewer agent (A2A): http://localhost:${reviewer.address().port}/.well-known/agent-card.json`))
        .catch((error) => console.error("ATS Reviewer agent didn't start:", error.message));
    }

    // The Portfolio Designer agent plans custom designs for the chat; the
    // chat falls back to planning in-process when it isn't running
    if (process.env.START_A2A_DESIGNER !== "false") {
      startDesigner()
        .then((designer) => console.log(`Portfolio Designer agent (A2A): http://localhost:${designer.address().port}/.well-known/agent-card.json`))
        .catch((error) => console.error("Portfolio Designer agent didn't start:", error.message));
    }
  } catch (error) {
    console.error("Failed to start server:", error.message);
    process.exit(1);
  }
}

startServer();
