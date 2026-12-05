import globals from "globals";
import pluginJs from "@eslint/js";
import pluginReact from "eslint-plugin-react";
import pluginPrettier from "eslint-plugin-prettier";
import pluginImport from "eslint-plugin-import";
import tseslint from "typescript-eslint";

/** @type {import('eslint').Linter.Config[]} */
export default tseslint.config(
  {
    ignores: [
      ".next/",
      "node_modules/",
      "public/",
      "dist/",
      "next-env.d.ts",
      "test-results/",
      "playwright-report/",
    ],
  },
  pluginJs.configs.recommended,
  ...tseslint.configs.recommended,
  pluginReact.configs.flat.recommended,
  {
    files: ["**/*.{js,mjs,cjs,jsx,ts,tsx}"],
    plugins: {
      prettier: pluginPrettier,
      react: pluginReact,
      import: pluginImport,
    },
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
    },
    settings: {
      react: {
        version: "detect",
      },
    },
    rules: {
      "prettier/prettier": ["error"],
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "no-useless-return": "error",
      "no-constant-condition": "warn",
      "no-mixed-operators": "error",
      "keyword-spacing": "error",
      "no-undef": "error",
      "no-whitespace-before-property": "error",
      "nonblock-statement-body-position": "error",
      "max-lines": ["error", { max: 1000 }],
      eqeqeq: ["error", "always"],
      "array-callback-return": ["error", { allowImplicit: false }],
      "for-direction": "error",
      "no-fallthrough": "error",
      "prefer-const": "error",
      "no-console": "error",
      "no-self-compare": "error",
      "no-unmodified-loop-condition": "error",
      "no-var": "error",
      "prefer-template": "error",
      "react/react-in-jsx-scope": "off",
      "react/prop-types": "off",
      "import/order": [
        "error",
        {
          groups: [
            "builtin",
            "external",
            "internal",
            "parent",
            "sibling",
            "index",
          ],
          pathGroups: [
            {
              pattern: "@/**",
              group: "internal",
              position: "before",
            },
          ],
          pathGroupsExcludedImportTypes: ["builtin", "external"],
          "newlines-between": "never",
        },
      ],
      "no-unused-expressions": "error",
      "react/self-closing-comp": "error",
      "react/jsx-no-target-blank": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "no-duplicate-imports": "error",
    },
  },
);
