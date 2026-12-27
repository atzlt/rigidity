import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const root = fileURLToPath(new URL("..", import.meta.url));
const distDir = join(root, "dist");
const outFile = join(root, process.env.PACK_OUT ?? "rigidity-demo.zip");

const TEXT_EXTENSIONS = /\.(?:html|js|mjs|css)$/;
// Root-relative URLs that break when the build is hosted under a subpath.
const ROOT_REFERENCE_PATTERNS = [
  /\b(?:src|href)\s*=\s*["']\/(?!\/)/g,
  /["'`]\/(?:assets|levels|src|public)\//g,
];

async function collect(dir) {
  const files = {};
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(files, await collect(full));
    } else {
      const key = relative(distDir, full).split(sep).join("/");
      files[key] = new Uint8Array(await readFile(full));
    }
  }
  return files;
}

function checkRelativeUrls(files) {
  const problems = [];
  for (const [name, data] of Object.entries(files)) {
    if (!TEXT_EXTENSIONS.test(name)) continue;
    const text = new TextDecoder().decode(data);
    for (const pattern of ROOT_REFERENCE_PATTERNS) {
      for (const match of text.matchAll(pattern)) {
        problems.push(`${name}: root-relative reference ${JSON.stringify(match[0])}`);
      }
    }
  }
  return problems;
}

try {
  const info = await stat(join(distDir, "index.html")).catch(() => null);
  if (!info) {
    console.error("dist/index.html not found. Run `npm run build` first.");
    process.exit(1);
  }

  const files = await collect(distDir);
  const names = Object.keys(files).sort();
  if (!names.includes("index.html")) {
    console.error("dist/index.html is missing from the archive root.");
    process.exit(1);
  }

  const problems = checkRelativeUrls(files);
  if (problems.length > 0) {
    console.error("Static build contains root-relative URLs:");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }

  const zipped = zipSync(files, { level: 6 });
  await writeFile(outFile, zipped);

  const listed = process.env.PACK_VERBOSE === "1" || process.argv.includes("--verbose");
  console.log(
    `Packed ${names.length} files into ${relative(root, outFile)} (${zipped.byteLength} bytes)`,
  );
  if (listed) {
    for (const name of names) console.log(`  ${name} (${files[name].byteLength} bytes)`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
