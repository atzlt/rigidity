#!/usr/bin/env node
/**
 * Generates the Markdown API reference under `docs/reference/` from the
 * source exports and their JSDoc comments. Run with `--check` to verify that
 * the checked-in reference is up to date without writing files.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAst } from "rolldown/parseAst";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REFERENCE_DIR = join(ROOT, "docs/reference");
const MANIFEST_PATH = join(ROOT, "docs/.vitepress/reference-manifest.json");
const CHECK = process.argv.includes("--check");

const ENTRY_POINTS = [
  {
    name: "core",
    title: "Core",
    source: "src/core/index.ts",
    modules: {
      entities: "Entities",
      geometry: "Geometry",
      rules: "Rules and deltas",
      session: "Sessions and transitions",
    },
  },
  {
    name: "pixi",
    title: "Pixi runtime",
    source: "src/pixi/index.ts",
    modules: {
      animator: "Animator",
      game: "Game definition",
      input: "Input bindings",
      layers: "Layers",
      play: "play() and app handle",
      presentation: "Presentation",
      projection: "Projection",
      runtime: "GameRuntime",
      visual: "Entity visuals",
    },
  },
  {
    name: "editor",
    title: "Editor",
    source: "src/editor/index.ts",
    modules: {
      workbench: "Level workbench",
    },
  },
];

const KIND_TITLES = {
  class: "Classes",
  interface: "Interfaces",
  type: "Type aliases",
  function: "Functions",
  variable: "Variables",
  enum: "Enumerations",
};
const KIND_ORDER = ["class", "interface", "type", "function", "variable", "enum"];

function parseSource(source) {
  return parseAst(source, { lang: "ts" });
}

function resolveTsFile(fromFile, request) {
  const base = resolve(dirname(fromFile), request);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`Cannot resolve ${request} from ${relative(ROOT, fromFile)}`);
}

function collectModuleFiles(entry) {
  const entryFile = resolve(ROOT, entry.source);
  const entrySource = readFileSync(entryFile, "utf8");
  const ast = parseSource(entrySource);
  const files = [];

  for (const node of ast.body) {
    if (node.type === "ExportAllDeclaration") {
      files.push(resolveTsFile(entryFile, node.source.value));
    } else if (node.type === "ExportNamedDeclaration" && node.source) {
      files.push(resolveTsFile(entryFile, node.source.value));
    }
  }
  return files;
}

function extractDocBlocks(source) {
  const blocks = [];
  const pattern = /\/\*\*([\s\S]*?)\*\//g;
  for (const match of source.matchAll(pattern)) {
    const start = match.index ?? 0;
    blocks.push({
      start,
      end: start + match[0].length,
      raw: match[1],
    });
  }
  return blocks;
}

function docBefore(docBlocks, source, start) {
  let best = null;
  for (const block of docBlocks) {
    if (block.end > start) continue;
    if (source.slice(block.end, start).trim() !== "") continue;
    if (!best || block.end > best.end) best = block;
  }
  return best ? parseDoc(best.raw) : null;
}

function stripDocComments(text) {
  return text
    .replace(/\/\*\*[\s\S]*?\*\//g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]*\n(?:[ \t]*\n)+/g, "\n")
    .trim();
}

function parseDoc(raw) {
  const lines = raw.split("\n").map((line) => line.replace(/^\s*\*\s?/, "").replace(/\s+$/, ""));
  const description = [];
  const tags = [];
  let current = null;

  for (const line of lines) {
    const tagMatch = /^@(\w+)\s*(.*)$/.exec(line);
    if (tagMatch) {
      current = { tag: tagMatch[1], lines: [tagMatch[2]] };
      tags.push(current);
    } else if (current) {
      current.lines.push(line);
    } else {
      description.push(line);
    }
  }

  return {
    description: description.join("\n").trim(),
    tags: tags.map((tag) => ({
      tag: tag.tag,
      text: tag.lines.join("\n").trim(),
    })),
  };
}

function docIsEmpty(doc) {
  return !doc || (!doc.description && doc.tags.length === 0);
}

function renderInlineMarkdown(text, indent = "") {
  return text
    .split("\n")
    .map((line) => (line.trim() === "" ? "" : line))
    .join("\n")
    .trim()
    .replace(/^/gm, indent);
}

function renderDoc(doc, indent = "") {
  if (docIsEmpty(doc)) return "";
  const chunks = [];
  if (doc.description) chunks.push(renderInlineMarkdown(doc.description, indent));

  const params = [];
  const simpleTags = [];
  const examples = [];
  for (const tag of doc.tags) {
    if (tag.tag === "param") {
      const match = /^(?:\{([^}]*)\}\s+)?(\S+)\s*([\s\S]*)$/.exec(tag.text);
      if (match) {
        params.push({ name: match[2], text: match[3].trim() });
      } else {
        params.push({ name: "", text: tag.text });
      }
    } else if (tag.tag === "returns" || tag.tag === "return") {
      simpleTags.push({ label: "Returns", text: tag.text });
    } else if (tag.tag === "defaultValue" || tag.tag === "default") {
      simpleTags.push({ label: "Default", text: tag.text });
    } else if (tag.tag === "deprecated") {
      simpleTags.push({ label: "Deprecated", text: tag.text });
    } else if (tag.tag === "remarks" || tag.tag === "note") {
      simpleTags.push({ label: "Remarks", text: tag.text });
    } else if (tag.tag === "example") {
      examples.push(tag.text);
    } else if (tag.tag === "see") {
      simpleTags.push({ label: "See also", text: tag.text });
    } else {
      simpleTags.push({ label: `@${tag.tag}`, text: tag.text });
    }
  }

  if (params.length > 0) {
    chunks.push(
      [
        `${indent}**Parameters**`,
        "",
        ...params.map((param) =>
          param.name
            ? `${indent}- \`${param.name}\`${param.text ? ` — ${param.text}` : ""}`
            : `${indent}- ${param.text}`,
        ),
      ].join("\n"),
    );
  }

  for (const item of simpleTags) {
    chunks.push(
      item.text
        ? `${indent}**${item.label}** — ${item.text.replace(/\n+/g, " ")}`
        : `${indent}**${item.label}**`,
    );
  }

  for (const example of examples) {
    const code = example.replace(/^```[^\n]*\n?|\n?```$/g, "").trim();
    chunks.push(`${indent}\`\`\`ts\n${code}\n\`\`\``);
  }

  return chunks.filter(Boolean).join("\n\n");
}

function memberName(member) {
  if (member.type === "TSIndexSignature") return null;
  if (member.key?.type === "Identifier" || member.key?.type === "PrivateIdentifier") {
    return member.key.name ?? null;
  }
  if (member.key?.type === "Literal") return String(member.key.value);
  return null;
}

function isPublicMember(member) {
  if (member.accessibility === "private" || member.accessibility === "protected") return false;
  const name = memberName(member);
  if (!name) return false;
  return !name.startsWith("#") && !name.startsWith("_");
}

function ensureSemicolon(text) {
  const trimmed = text.trim().replace(/[;,]+$/, "");
  return `${trimmed};`;
}

function functionSignature(node, source) {
  if (node.type === "TSDeclareFunction") {
    return ensureSemicolon(source.slice(node.start, node.end));
  }
  const head = source.slice(node.start, node.body.start).trim();
  return ensureSemicolon(head);
}

function classMemberSignature(member, source) {
  if (member.type === "PropertyDefinition") {
    return ensureSemicolon(source.slice(member.start, member.end));
  }
  const head = source.slice(member.start, member.value.body.start).trim();
  return ensureSemicolon(head);
}

function extractSymbols(file) {
  const source = readFileSync(file, "utf8");
  const ast = parseSource(source);
  const docBlocks = extractDocBlocks(source);
  const symbols = new Map();
  const undocumented = [];

  const add = (symbol) => {
    const existing = symbols.get(symbol.name);
    if (existing) {
      existing.signatures.push(...symbol.signatures);
      existing.doc ||= symbol.doc;
      return;
    }
    symbols.set(symbol.name, { ...symbol, signatures: [...symbol.signatures] });
  };

  for (const node of ast.body) {
    if (node.type !== "ExportNamedDeclaration" || !node.declaration) continue;
    const declaration = node.declaration;
    const doc = docBefore(docBlocks, source, node.start);

    if (declaration.type === "FunctionDeclaration" || declaration.type === "TSDeclareFunction") {
      const name = declaration.id.name;
      const existing = symbols.get(name);
      const isOverload = declaration.type === "TSDeclareFunction";
      const signature = functionSignature(declaration, source);
      if (isOverload || !existing?.signatures.length) {
        add({
          kind: "function",
          name,
          signatures: [signature],
          doc,
        });
      } else if (existing && !existing.doc) {
        existing.doc = doc;
      }
      continue;
    }

    if (declaration.type === "TSInterfaceDeclaration") {
      const name = declaration.id.name;
      const code = stripDocComments(source.slice(node.start, node.end));
      const members = [];
      for (const member of declaration.body.body) {
        const memberDoc = docBefore(docBlocks, source, member.start);
        if (docIsEmpty(memberDoc)) continue;
        const label = memberName(member);
        if (!label) continue;
        members.push({ name: label, doc: memberDoc });
      }
      add({ kind: "interface", name, signatures: [code], doc, members });
      continue;
    }

    if (declaration.type === "TSTypeAliasDeclaration") {
      const name = declaration.id.name;
      add({
        kind: "type",
        name,
        signatures: [stripDocComments(source.slice(node.start, node.end))],
        doc,
      });
      continue;
    }

    if (declaration.type === "TSEnumDeclaration") {
      const name = declaration.id.name;
      add({
        kind: "enum",
        name,
        signatures: [stripDocComments(source.slice(node.start, node.end))],
        doc,
      });
      continue;
    }

    if (declaration.type === "ClassDeclaration") {
      const name = declaration.id.name;
      const header = stripDocComments(source.slice(node.start, declaration.body.start)).trim();
      const members = [];
      for (const member of declaration.body.body) {
        if (!["PropertyDefinition", "MethodDefinition"].includes(member.type)) continue;
        if (!isPublicMember(member)) continue;
        const memberNameValue = memberName(member);
        const memberDoc = docBefore(docBlocks, source, member.start);
        members.push({
          name: memberNameValue === "constructor" ? "constructor" : memberNameValue,
          signature: classMemberSignature(member, source),
          doc: memberDoc,
        });
      }
      add({ kind: "class", name, signatures: [header], doc, members });
      continue;
    }

    if (declaration.type === "VariableDeclaration") {
      for (const declarator of declaration.declarations) {
        if (declarator.id.type !== "Identifier") continue;
        const name = declarator.id.name;
        const annotation = declarator.id.typeAnnotation;
        const annotationText = annotation ? source.slice(annotation.start, annotation.end) : "";
        const initializerText = declarator.init
          ? ` = ${stripDocComments(source.slice(declarator.init.start, declarator.init.end))}`
          : "";
        const variableCode = ensureSemicolon(
          `export const ${name}${annotationText}${initializerText}`,
        );
        add({
          kind: "variable",
          name,
          signatures: [variableCode],
          doc: docBefore(docBlocks, source, node.start),
        });
      }
      continue;
    }
  }

  for (const symbol of symbols.values()) {
    if (docIsEmpty(symbol.doc)) {
      undocumented.push(symbol.name);
    }
    if (symbol.members) {
      for (const member of symbol.members) {
        if (docIsEmpty(member.doc)) undocumented.push(`${symbol.name}.${member.name}`);
      }
    }
  }

  return { symbols: [...symbols.values()], undocumented };
}

function renderInterfaceMembers(members) {
  if (!members || members.length === 0) return "";
  const lines = ["**Member details**", ""];
  for (const member of members) {
    const doc = renderDoc(member.doc);
    const flat = doc
      .split("\n\n")
      .map((chunk) => chunk.replace(/\n/g, " "))
      .join("<br>");
    lines.push(`- \`${member.name}\` — ${flat}`);
  }
  return lines.join("\n");
}

function renderSymbol(symbol) {
  const parts = [`### ${symbol.name}`];

  if (symbol.doc) {
    parts.push(renderDoc(symbol.doc));
  }

  const signatures = symbol.signatures.join("\n");
  parts.push(["```ts", signatures, "```"].join("\n"));

  if (symbol.kind === "interface") {
    const memberDetails = renderInterfaceMembers(symbol.members);
    if (memberDetails) parts.push(memberDetails);
  }

  if (symbol.kind === "class" && symbol.members?.length) {
    const memberParts = ["**Members**"];
    for (const member of symbol.members) {
      memberParts.push(`#### ${member.name}`);
      if (!docIsEmpty(member.doc)) memberParts.push(renderDoc(member.doc));
      memberParts.push(["```ts", member.signature, "```"].join("\n"));
    }
    parts.push(memberParts.join("\n\n"));
  }

  return parts.filter(Boolean).join("\n\n");
}

function renderModulePage(entry, moduleName, moduleFile, symbols) {
  const relativeFile = relative(ROOT, moduleFile).split("\\").join("/");
  const title = entry.modules[moduleName] ?? moduleName;
  const lines = [
    `<!-- Generated by scripts/build-api-docs.mjs. Do not edit by hand. -->`,
    "",
    `# ${title}`,
    "",
    `Source: \`${relativeFile}\``,
  ];

  const sorted = [...symbols].sort((a, b) => a.name.localeCompare(b.name));
  for (const kind of KIND_ORDER) {
    const group = sorted.filter((symbol) => symbol.kind === kind);
    if (group.length === 0) continue;
    lines.push("", `## ${KIND_TITLES[kind]}`);
    for (const symbol of group) {
      lines.push("", renderSymbol(symbol));
    }
  }

  return `${lines.join("\n")}\n`;
}

function renderReferenceIndex(entries) {
  const lines = [
    "<!-- Generated by scripts/build-api-docs.mjs. Do not edit by hand. -->",
    "",
    "# API reference",
    "",
    "Generated from the source exports and their JSDoc comments. Each page covers one module and links every public declaration from its entry point.",
  ];
  for (const entry of entries) {
    lines.push("", `## ${entry.title}`);
    for (const moduleEntry of entry.modules) {
      lines.push(
        `- [${moduleEntry.title}](${moduleEntry.link})${moduleEntry.source ? ` — \`${moduleEntry.source}\`` : ""}`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

function generate() {
  const outputs = new Map();
  const manifest = {};
  const indexEntries = [];

  for (const entry of ENTRY_POINTS) {
    const files = collectModuleFiles(entry);
    const modules = [];
    const allUndocumented = [];

    for (const file of files) {
      const moduleName = relative(dirname(resolve(ROOT, entry.source)), file)
        .replace(/\.tsx?$/, "")
        .split("\\")
        .join("/");
      const { symbols, undocumented } = extractSymbols(file);
      allUndocumented.push(...undocumented.map((name) => `${entry.name}/${moduleName}: ${name}`));

      const pagePath = join(REFERENCE_DIR, entry.name, `${moduleName}.md`);
      const page = renderModulePage(entry, moduleName, file, symbols);
      outputs.set(pagePath, page);
      modules.push({
        text: entry.modules[moduleName] ?? moduleName,
        link: `/reference/${entry.name}/${moduleName}`,
        source: relative(ROOT, file).split("\\").join("/"),
      });
    }

    if (allUndocumented.length > 0) {
      console.error(
        `Missing JSDoc for public exports:\n${allUndocumented.map((name) => `  - ${name}`).join("\n")}`,
      );
      process.exitCode = 1;
    }

    manifest[entry.name] = {
      title: entry.title,
      items: modules.map(({ text, link }) => ({ text, link })),
    };
    indexEntries.push({
      title: entry.title,
      modules: modules.map((page) => ({
        title: page.text,
        link: page.link,
        source: page.source,
      })),
    });
  }

  outputs.set(join(REFERENCE_DIR, "index.md"), renderReferenceIndex(indexEntries));

  outputs.set(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  return outputs;
}

function listExistingReferenceFiles(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files.push(...listExistingReferenceFiles(path));
    else if (name.endsWith(".md")) files.push(path);
  }
  return files;
}

function check(outputs) {
  const problems = [];
  for (const [path, content] of outputs) {
    const relativePath = relative(ROOT, path).split("\\").join("/");
    if (!existsSync(path)) {
      problems.push(`missing ${relativePath}`);
      continue;
    }
    if (readFileSync(path, "utf8") !== content) problems.push(`out of date ${relativePath}`);
  }
  for (const path of listExistingReferenceFiles(REFERENCE_DIR)) {
    if (!outputs.has(path)) {
      problems.push(`stale ${relative(ROOT, path).split("\\").join("/")}`);
    }
  }

  if (problems.length > 0) {
    console.error(`API reference is out of date. Run \`npm run docs:api\`.\n`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log(`API reference is up to date (${outputs.size} files).`);
}

function write(outputs) {
  if (existsSync(REFERENCE_DIR)) rmSync(REFERENCE_DIR, { recursive: true, force: true });
  for (const [path, content] of outputs) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  console.log(`Generated API reference (${outputs.size} files).`);
}

const outputs = generate();
if (CHECK) check(outputs);
else write(outputs);
