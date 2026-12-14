import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildPublicRouteSpecs,
  writePublicRouteAdapters,
} from "../lib/public-routes.mjs";

const publicOrigin = "https://devi-y.github.io/aurumer/";
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(scriptDirectory, "..");
const snapshot = JSON.parse(
  await readFile(resolve(projectRoot, "data/live-snapshot.json"), "utf8"),
);
const aShareCodes = (snapshot.aShare?.quotes || []).map((item) => item.code);
const specs = buildPublicRouteSpecs(snapshot, { aShareCodes });

await writePublicRouteAdapters(projectRoot, specs);
const lastModified = snapshot.updatedAt?.slice(0, 10) || new Date().toISOString().slice(0, 10);
const sitemapUrls = [
  "/",
  ...specs.filter((spec) => spec.sitemap !== false).map((spec) => spec.route),
].map((route) => {
  const priority = route === "/" ? "1.0" : route.split("/").length === 2 ? "0.8" : "0.7";
  return `  <url>\n    <loc>${new URL(route.replace(/^\//, ""), publicOrigin).href}</loc>\n    <lastmod>${lastModified}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
});
await writeFile(
  resolve(projectRoot, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls.join("\n")}\n</urlset>\n`,
  "utf8",
);
console.log(`已生成 ${specs.length} 个公开短链接入口与 sitemap.xml`);
