import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, join, relative } from "node:path";
const [directory, outputDirectory] = process.argv.slice(2);
if (!directory || !outputDirectory || process.argv.length !== 4) throw Error("Usage: profile-account-next-docs.mjs build-directory output-directory");
const root = resolve(directory), output = resolve(outputDirectory);
await mkdir(output, { recursive: true });
const nextVersion = JSON.parse(await readFile(join(root, "node_modules/next/package.json"), "utf8")).version;
const docs = join(root, "node_modules/next/dist/docs");
const files = [];
async function walk(path) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const full = join(path, entry.name);
    if (entry.isDirectory()) await walk(full);
    else if (/\.(md|mdx)$/.test(entry.name)) files.push(full);
  }
}
try { await walk(docs); }
catch (error) {
  if (error.code !== "ENOENT") throw error;
  console.log("Bundled Next docs directory not available for installed Next " + nextVersion);
}
const chosen = [
  files.find((path) => /(?:^|\/)(?:\d+-)?debugging\.(?:md|mdx)$/.test(path)),
  files.find((path) => /(?:^|\/)(?:\d+-)?caching\.(?:md|mdx)$/.test(path)),
  files.find((path) => /\/cli\/(?:\d+-)?next\.(?:md|mdx)$/.test(path)),
].filter(Boolean);
const manifest = { version: nextVersion, directory: "node_modules/next/dist/docs", matchingGuides: files.filter((path) => /debug|cach|cli/i.test(path)).map((path) => relative(docs, path)), printedGuides: chosen.map((path) => relative(docs, path)) };
await writeFile(join(output, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log("NEXT_BUNDLED_DOC_MANIFEST " + JSON.stringify(manifest));
for (const path of chosen) {
  const name = relative(docs, path), content = await readFile(path, "utf8");
  console.log("NEXT_BUNDLED_DOC_BEGIN " + name + " version=" + nextVersion);
  console.log(content);
  console.log("NEXT_BUNDLED_DOC_END " + name);
  await writeFile(join(output, name.replace(/[\\/]/g, "_")), content);
}
