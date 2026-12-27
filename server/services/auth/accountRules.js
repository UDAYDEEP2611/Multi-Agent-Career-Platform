// Sign-up rules, shared by the server (controllers/authController.js) and the
// demo, which keeps accounts in the browser (client/src/demo/demoUsers.js).

// What's wrong with a sign-up's details, or their cleaned-up form
const signUpDetails = ({ username, email, password, confirmPassword } = {}) => {
  if (!username || !email || !password || !confirmPassword) {
    return { problem: "All fields are required" };
  }

  const cleanUsername = String(username).trim().toLowerCase();
  const cleanEmail = String(email).trim().toLowerCase();

  if (!/^[a-z0-9_]{3,30}$/.test(cleanUsername)) {
    return { problem: "Username must be 3-30 characters: letters, numbers or underscores" };
  }

  if (/^guest_/.test(cleanUsername)) {
    return { problem: "Usernames starting with guest_ are kept for guest accounts" };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { problem: "Enter a valid email address" };
  }

  if (typeof password !== "string" || password.length < 12 || password.length > 72) {
    return { problem: "Password must be between 12 and 72 characters" };
  }

  if (password !== confirmPassword) {
    return { problem: "Passwords do not match" };
  }

  return { username: cleanUsername, email: cleanEmail, password };
};

const ACCOUNT_MESSAGES = {
  taken: "Username or email is already registered",
  created: "Account created successfully",
  missingLogin: "Username/email and password are required",
  badLogin: "Invalid credentials",
  signedIn: "Login successful",
  kept: "Your account is saved. Sign in with your username or email from now on.",
  notGuest: "This isn't a guest account",
  full: (limit) => `This site is limited to ${limit} accounts and is full. Contact the site administrator.`
};

module.exports = { signUpDetails, ACCOUNT_MESSAGES };
