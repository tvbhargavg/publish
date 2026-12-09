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

  upstreamTarget: (value: string) => {
    const v = value.trim();
    if (!v) return "Target address is required.";
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `http://${v}`;
    try {
      const parsed = new URL(withScheme);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return "Only http:// and https:// targets are supported.";
      }
      if (!parsed.hostname || parsed.username || parsed.password) {
        return "Enter a valid host or IP:port (e.g. http://72.61.224.2:5006).";
      }
      if ((parsed.pathname !== "" && parsed.pathname !== "/") || parsed.search || parsed.hash) {
        return "Enter the base server address only (no path like /login or query string).";
      }
      return true;
    } catch {
      return "Enter a valid address like http://72.61.224.2:5006 or 72.61.224.2:5006.";
    }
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
