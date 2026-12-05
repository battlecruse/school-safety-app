import { writeFileSync } from "node:fs";

const version = process.env.NEXT_PUBLIC_APP_VERSION || process.env.GITHUB_SHA || "dev";
writeFileSync("public/version.json", `${JSON.stringify({ version })}\n`);
