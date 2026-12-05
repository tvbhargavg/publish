const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUBDOMAIN_RE = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

export const validators = {
  required:
    (label = "This field") =>
    (value: string) =>
      value.trim().length > 0 || `${label} is required.`,

  email: (value: string) => {
    const v = value.trim();
    if (!v) return "Email is required.";
    if (v.length > 190 || !EMAIL_RE.test(v)) {
      return "Enter a valid email address.";
    }
    return true;
  },

  password:
    (min = 10) =>
    (value: string) => {
      if (!value) return "Password is required.";
      if (value.length < min) {
        return `Password must be at least ${min} characters.`;
      }
      if (value.length > 200) {
        return "Password must not exceed 200 characters.";
      }
      return true;
    },

  subdomain: (value: string) => {
    const v = value.trim().toLowerCase();
    if (!v) return "Subdomain is required.";
    if (!SUBDOMAIN_RE.test(v)) {
      return "3-63 characters: lowercase letters, numbers, and hyphens.";
    }
    return true;
  },

  intRange:
    (min: number, max: number, optional = false) =>
    (value: string) => {
      const v = value.trim();
      if (!v) {
        return optional ? true : `Value must be between ${min} and ${max}.`;
      }
      const n = Number(v);
      if (!Number.isInteger(n) || n < min || n > max) {
        return `Must be a whole number between ${min} and ${max}.`;
      }
      return true;
    },
};
