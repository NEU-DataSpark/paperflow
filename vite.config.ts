import { defineConfig } from "vite-plus"

export default defineConfig({
  pack: {
    entry: ["src/cli.ts"],
    format: ["esm"],
    platform: "node",
    clean: true,
  },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/tmp.ts"],
  },
  fmt: {
    semi: false,
    printWidth: 200,
    ignorePatterns: ["**/*.md", "**/*.json", "**/*.yaml", "**/*.yml", "**/*.svg", "pnpm-lock.yaml", "dist/**", "skills/third-party/**", "src/generated/**"],
  },
  lint: {
    ignorePatterns: ["dist", "skills/third-party"],
  },
})
