// Which customization is advanced (Pro). Basic, on every plan: choosing a
// design, what each resume includes (sections, entries, details, how many),
// and resume-only wording. Advanced: your own colours, typography and layout
// (custom portfolio designs) and a resume's accent colour, sizes, columns,
// section order and skill style. Shared with the demo.

const ADVANCED_RESUME_KEYS = ["accent", "tweaks", "columns", "skillStyle", "order"];

const isSet = (value) => {
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
};

// The advanced settings a resume-settings change asks for (clearing one is fine)
const advancedResumeChanges = (changes = {}) => ADVANCED_RESUME_KEYS.filter((key) => isSet(changes[key]));

const PRO_CUSTOMIZATION_MESSAGE = "Your own colours, typography and layout are part of the Pro plan. Upgrade to customize designs.";

const PRO_TEMPLATE_MESSAGE = "This is a premium design, part of the Pro plan. Upgrade to customize and export it.";

// The error the workspace throws for a Free account; controllers reply 403
function proCustomizationError(entitlement = "advancedCustomization") {
  const error = new Error(entitlement === "premiumTemplates" ? PRO_TEMPLATE_MESSAGE : PRO_CUSTOMIZATION_MESSAGE);
  error.code = "PRO_REQUIRED";
  error.entitlement = entitlement;
  error.status = 403;
  return error;
}

module.exports = { ADVANCED_RESUME_KEYS, advancedResumeChanges, proCustomizationError, PRO_CUSTOMIZATION_MESSAGE };
