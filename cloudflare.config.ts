import { defineConfig } from "cf/config";

export default defineConfig({
  accountId: process.env.QUESTIONS_ACCOUNT_ID,
  worker: {
    name: "app-composer-questions",
    compatibilityDate: "2026-10-24",
    workersDev: true,
    previewUrls: false,
    assets: { notFoundHandling: "404-page" },
  },
});
