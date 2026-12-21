import {
  MESSAGES, hasLiveLink, isEmail, newToken, passwordProblem, resetEmail, resetLink, withNewLink
} from "../../../server/services/auth/resetLinks";
import accounts from "./demoAccounts.json";
import { saveStore, storeFor } from "./demoStore";

// The server's forgot and reset password endpoints
// (controllers/passwordResetController.js), by the same rules
// (server/services/auth/resetLinks.js), on the demo accounts. The demo can't
// send email, so the reply carries the email the server would send, and the
// Forgot password page shows it as a demo inbox.

const ok = (body) => ({ status: 200, body: { success: true, ...body } });
const fail = (status, message) => ({ status, body: { success: false, message } });

// The demo accounts that have an email and could sign in with a password:
// not the guest, whose data goes when it ends
async function accountWith(test) {
  for (const { id, guest } of accounts) {
    if (guest) continue;
    const store = await storeFor(id);
    if (test(store)) return { id, store };
  }
  return null;
}

const siteUrl = () => `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}`;

export async function passwordResetReply(path, body) {
  if (path === "/api/auth/forgot-password") {
    if (!isEmail(body?.email)) return fail(400, MESSAGES.badEmail);
    const email = body.email.trim().toLowerCase();
    const found = await accountWith((store) => store["/api/auth/me"]?.user?.email?.toLowerCase() === email);
    // The same reply for unknown emails, as on the server
    if (!found) return ok({ message: MESSAGES.sent });

    const { token, hash } = newToken();
    found.store.resetLinks = withNewLink(found.store.resetLinks, hash);
    saveStore(found.id);
    const user = found.store["/api/auth/me"].user;
    const mail = resetEmail({ username: user.username, link: resetLink(siteUrl(), token) });
    return ok({
      message: MESSAGES.sent,
      demoEmail: { to: user.email, subject: mail.subject, greeting: mail.greeting, intro: mail.intro, outro: mail.outro, path: `/reset-password?token=${token}` }
    });
  }

  const token = body?.token;
  const found = await accountWith((store) => hasLiveLink(store.resetLinks, token));

  if (path === "/api/auth/reset-password/check") return found ? ok({}) : fail(400, MESSAGES.failed);

  if (path === "/api/auth/reset-password") {
    if (!found) return fail(400, MESSAGES.failed);
    const problem = passwordProblem(body?.password, body?.confirmPassword);
    if (problem) return fail(400, problem);
    // Demo accounts open without a password, so the password isn't kept;
    // as on the server, every link for the account ends
    found.store.resetLinks = [];
    saveStore(found.id);
    return ok({ message: MESSAGES.done });
  }

  return null;
}
