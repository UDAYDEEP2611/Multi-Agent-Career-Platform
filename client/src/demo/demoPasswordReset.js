import {
  MESSAGES, hasLiveLink, isEmail, newToken, passwordProblem, resetEmail, resetLink, withNewLink
} from "../../../server/services/auth/resetLinks";
import accounts from "./demoAccounts.json";
import { browserUsers, saveStore, storeFor } from "./demoStore";
import { setBrowserPassword } from "./demoUsers";

// The server's forgot and reset password endpoints
// (controllers/passwordResetController.js), by the same rules
// (server/services/auth/resetLinks.js), on the demo accounts. The demo can't
// send email, so the reply carries the email the server would send, and the
// Forgot password page shows it as a demo inbox.

const ok = (body) => ({ status: 200, body: { success: true, ...body } });
const fail = (status, message) => ({ status, body: { success: false, message } });

// The demo accounts that have an email and could sign in with a password:
// the sample people and the accounts made in this browser, not the guest,
// whose data goes when it ends
async function accountWith(test) {
  const ids = [...accounts.filter((account) => !account.guest).map((account) => account.id), ...browserUsers().map((user) => user.id)];
  for (const id of ids) {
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
    // An account made in this browser takes the new password; the sample
    // people open without one. As on the server, every link ends.
    await setBrowserPassword(found.id, body.password);
    found.store.resetLinks = [];
    saveStore(found.id);
    return ok({ message: MESSAGES.done });
  }

  return null;
}
