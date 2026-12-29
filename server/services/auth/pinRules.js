// The 4-digit PIN that, with the password, opens the locked pages (Activity
// Log, Agent Memory, Knowledge Docs, MCP Access). Shared with the demo
// (client/src/demo/demoActivity.js).

const PIN_LENGTH = 4;
// Wrong PINs in a row before the PIN is refused for a while
const MAX_PIN_FAILURES = 5;
const PIN_LOCK_MINUTES = 15;
// The pages the PIN guards, for the lock screen and the API
const LOCKED_AREAS = ["activity", "memory", "knowledge", "mcp"];

// "1234" -> null; anything else -> why it can't be a PIN
function pinProblem(pin) {
  if (typeof pin !== "string" || !new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) return `The PIN must be ${PIN_LENGTH} digits`;
  const digits = [...pin].map(Number);
  if (digits.every((digit) => digit === digits[0])) return "Pick a PIN that isn't one digit repeated";
  const steps = digits.slice(1).map((digit, index) => digit - digits[index]);
  if (steps.every((step) => step === 1) || steps.every((step) => step === -1)) return "Pick a PIN that isn't a run of digits like 1234";
  return null;
}

const isPinShaped = (pin) => typeof pin === "string" && new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin);

module.exports = { PIN_LENGTH, MAX_PIN_FAILURES, PIN_LOCK_MINUTES, LOCKED_AREAS, pinProblem, isPinShaped };
