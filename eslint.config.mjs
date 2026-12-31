import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: import.meta.dirname });

const config = [
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts", "src/db/migrations/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      // Pages ship no client-side JavaScript, so internal links are plain
      // anchors on purpose. `next/link` is a client component.
      "@next/next/no-html-link-for-pages": "off",
    },
  },
];

export default config;
