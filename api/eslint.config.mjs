import globals from "globals";
import pluginJs from "@eslint/js";
import pluginImport from "eslint-plugin-import";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["dist/", "node_modules/", "coverage/", "prisma/migrations/"],
  },
  pluginJs.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    plugins: {
      import: pluginImport,
    },
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      "no-useless-return": "error",
      "no-constant-condition": "warn",
      "no-mixed-operators": "error",
      "keyword-spacing": "error",
      "no-whitespace-before-property": "error",
      "nonblock-statement-body-position": "error",
      "max-lines": ["error", { max: 1000 }],
      eqeqeq: ["error", "always"],
      "array-callback-return": ["error", { allowImplicit: false }],
      "for-direction": "error",
      "no-fallthrough": "error",
      "prefer-const": "error",
      "no-self-compare": "error",
      "no-unmodified-loop-condition": "error",
      "no-var": "error",
      "prefer-template": "error",
      "no-unused-expressions": "error",
      "no-duplicate-imports": "error",
      "import/order": [
        "error",
        {
          groups: ["builtin", "external", "internal", "parent", "sibling", "index"],
          "newlines-between": "never",
        },
      ],
    },
  },
);
