#!/usr/bin/env node
/** Generate symbol-oriented VitePress API pages from exported TypeScript declarations and JSDoc. */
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
      helpers: "Helpers",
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
    modules: { workbench: "Level workbench" },
  },
];

const KIND_TITLE = {
  class: "Classes",
  interface: "Interfaces",
  type: "Types",
  function: "Functions",
  variable: "Constants",
  enum: "Enumerations",
};
const KIND_ORDER = ["class", "interface", "type", "enum", "variable", "function"];
// These aliases name concepts that users are likely to look up directly.
// Smaller structural aliases stay in their module catalog.
const STANDALONE_TYPES = new Set([
  "Direction",
  "Grid",
  "SessionHistory",
  "SessionStatus",
  "TransitionKind",
  "ProjectionFactory",
  "LayerDefinition",
  "TextureRef",
  "ValueOr",
  "EntityVisualFactory",
  "EntityVisualDefinition",
  "AnimatorFactory",
  "DefaultAnimatorFactory",
  "Motion",
]);
const INTERNAL_SYMBOLS = new Set(["createEntityVisual", "isEditableTarget"]);

function hasSymbolPage(symbol) {
  return (
    symbol.kind === "class" ||
    symbol.kind === "interface" ||
    symbol.kind === "function" ||
    symbol.kind === "enum" ||
    (symbol.kind === "type" && STANDALONE_TYPES.has(symbol.name))
  );
}

function isInternal(symbolName, doc) {
  return INTERNAL_SYMBOLS.has(symbolName) || doc?.tags.some(({ tag }) => tag === "internal");
}

function parseSource(source) {
  return parseAst(source, { lang: "ts" });
}

function resolveTsFile(fromFile, request) {
  const base = resolve(dirname(fromFile), request);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`Cannot resolve ${request} from ${relative(ROOT, fromFile)}`);
}

function collectModuleFiles(entry) {
  const entryFile = resolve(ROOT, entry.source);
  const ast = parseSource(readFileSync(entryFile, "utf8"));
  return ast.body
    .filter(
      (node) =>
        node.type === "ExportAllDeclaration" ||
        (node.type === "ExportNamedDeclaration" && node.source),
    )
    .map((node) => resolveTsFile(entryFile, node.source.value));
}

function extractDocBlocks(source) {
  return [...source.matchAll(/\/\*\*([\s\S]*?)\*\//g)].map((match) => ({
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
    raw: match[1],
  }));
}

function parseDoc(raw) {
  const lines = raw.split("\n").map((line) => line.replace(/^\s*\*\s?/, "").replace(/\s+$/, ""));
  const description = [];
  const tags = [];
  let current;
  for (const line of lines) {
    const tagMatch = /^@(\w+)\s*(.*)$/.exec(line);
    if (tagMatch) {
      current = { tag: tagMatch[1], lines: [tagMatch[2]] };
      tags.push(current);
    } else if (current) current.lines.push(line);
    else description.push(line);
  }
  return {
    description: description.join("\n").trim(),
    tags: tags.map(({ tag, lines: tagLines }) => ({ tag, text: tagLines.join("\n").trim() })),
  };
}

function docBefore(blocks, source, start) {
  let found;
  for (const block of blocks) {
    if (block.end > start) continue;
    if (source.slice(block.end, start).trim() !== "") continue;
    if (!found || block.end > found.end) found = block;
  }
  return found ? parseDoc(found.raw) : null;
}

function docIsEmpty(doc) {
  return !doc || (!doc.description && doc.tags.length === 0);
}

function stripDocComments(text) {
  return text
    .replace(/\/\*\*[\s\S]*?\*\//g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]*\n(?:[ \t]*\n)+/g, "\n")
    .trim();
}

function identifier(member) {
  if (member.type === "TSIndexSignature") return null;
  if (member.key?.type === "Identifier" || member.key?.type === "PrivateIdentifier")
    return member.key.name;
  if (member.key?.type === "Literal") return String(member.key.value);
  return null;
}

function publicMember(member) {
  const name = identifier(member);
  return (
    name &&
    member.accessibility !== "private" &&
    member.accessibility !== "protected" &&
    !name.startsWith("_") &&
    !name.startsWith("#")
  );
}

function semicolon(text) {
  return `${text.trim().replace(/[;,]+$/, "")};`;
}

function memberSignature(member, source) {
  if (member.type === "PropertyDefinition")
    return semicolon(source.slice(member.start, member.end));
  if (member.type === "MethodDefinition")
    return semicolon(source.slice(member.start, member.value.body.start));
  if (
    member.type === "TSMethodSignature" ||
    member.type === "TSPropertySignature" ||
    member.type === "TSCallSignatureDeclaration"
  ) {
    return semicolon(source.slice(member.start, member.end));
  }
  return semicolon(source.slice(member.start, member.end));
}

function functionSignature(node, source) {
  if (node.type === "TSDeclareFunction") return semicolon(source.slice(node.start, node.end));
  return semicolon(source.slice(node.start, node.body.start));
}

function extractSymbols(file) {
  const source = readFileSync(file, "utf8");
  const ast = parseSource(source);
  const blocks = extractDocBlocks(source);
  const symbols = [];
  const undocumented = [];

  for (const exported of ast.body) {
    if (exported.type !== "ExportNamedDeclaration" || !exported.declaration) continue;
    const declaration = exported.declaration;
    const doc = docBefore(blocks, source, exported.start);
    if (["FunctionDeclaration", "TSDeclareFunction"].includes(declaration.type)) {
      if (isInternal(declaration.id.name, doc)) continue;
      const name = declaration.id.name;
      const prior = symbols.find((item) => item.name === name && item.kind === "function");
      if (declaration.type === "TSDeclareFunction" || !prior) {
        if (prior) prior.signatures.push(functionSignature(declaration, source));
        else
          symbols.push({
            kind: "function",
            name,
            signatures: [functionSignature(declaration, source)],
            doc,
          });
      } else if (!prior.doc) prior.doc = doc;
      continue;
    }

    if (declaration.type === "TSInterfaceDeclaration" || declaration.type === "ClassDeclaration") {
      if (isInternal(declaration.id.name, doc)) continue;
      const kind = declaration.type === "ClassDeclaration" ? "class" : "interface";
      const declarationHead = stripDocComments(
        source.slice(exported.start, declaration.body.start),
      );
      const members = [];
      for (const member of declaration.type === "ClassDeclaration"
        ? declaration.body.body
        : declaration.body.body) {
        if (
          declaration.type === "ClassDeclaration" &&
          !["PropertyDefinition", "MethodDefinition"].includes(member.type)
        )
          continue;
        if (!publicMember(member)) continue;
        const name = identifier(member);
        members.push({
          name,
          signature: memberSignature(member, source),
          doc: docBefore(blocks, source, member.start),
          memberKind:
            member.type === "MethodDefinition"
              ? member.kind === "get" || member.kind === "set"
                ? "field"
                : "method"
              : member.type === "TSMethodSignature"
                ? "method"
                : "field",
        });
      }
      const declarationText = [
        `${declarationHead.trim()} {`,
        ...members.flatMap(({ signature }) => signature.split("\n").map((line) => `  ${line}`)),
        "}",
      ].join("\n");
      symbols.push({
        kind,
        name: declaration.id.name,
        signatures: [declarationText],
        doc,
        members,
      });
      continue;
    }

    if (declaration.type === "TSTypeAliasDeclaration" || declaration.type === "TSEnumDeclaration") {
      if (isInternal(declaration.id.name, doc)) continue;
      const kind = declaration.type === "TSEnumDeclaration" ? "enum" : "type";
      symbols.push({
        kind,
        name: declaration.id.name,
        signatures: [stripDocComments(source.slice(exported.start, exported.end))],
        doc,
      });
      continue;
    }

    if (declaration.type === "VariableDeclaration") {
      for (const item of declaration.declarations) {
        if (item.id.type !== "Identifier") continue;
        if (isInternal(item.id.name, doc)) continue;
        const name = item.id.name;
        const annotation = item.id.typeAnnotation
          ? source.slice(item.id.typeAnnotation.start, item.id.typeAnnotation.end)
          : "";
        const value = item.init
          ? ` = ${stripDocComments(source.slice(item.init.start, item.init.end))}`
          : "";
        symbols.push({
          kind: "variable",
          name,
          signatures: [semicolon(`export const ${name}${annotation}${value}`)],
          doc,
        });
      }
    }
  }

  for (const symbol of symbols) {
    if (docIsEmpty(symbol.doc)) undocumented.push(symbol.name);
    for (const member of symbol.members ?? [])
      if (docIsEmpty(member.doc)) undocumented.push(`${symbol.name}.${member.name}`);
  }
  return { symbols, undocumented };
}

function mdCode(value) {
  return `\`${value.replaceAll("`", "\\`").replaceAll("|", "\\|")}\``;
}

function htmlText(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function oneLine(text) {
  return text.replace(/\s+/g, " ").trim();
}

function tableCell(text) {
  return oneLine(text).replace(/\|/g, "\\|");
}

function renderTags(doc, symbolRoutes = new Map()) {
  const out = [];
  const params = [];
  let hasExamples = false;
  for (const { tag, text } of doc?.tags ?? []) {
    if (tag === "example") {
      const code = text.replace(/^```[^\n]*\n?|\n?```$/g, "").trim();
      if (!hasExamples) out.push("\n\n## Examples");
      out.push(`\n\n\x60\x60\x60ts\n${code}\n\x60\x60\x60`);
      hasExamples = true;
    } else if (tag === "see") {
      const target = text.trim().replace(/^\{@link\s+|\}$/g, "");
      const route = symbolRoutes.get(target);
      out.push(`\n\n**See also:** ${route ? `[${mdCode(target)}](${route})` : mdCode(target)}`);
    } else if (["remarks", "note"].includes(tag)) {
      out.push(`\n\n### Remarks\n\n${text}`);
    } else if (tag === "param" || tag === "typeParam") {
      const match = /^(?:\{([^}]*)\}\s+)?(\S+)\s*([\s\S]*)$/.exec(text);
      params.push(match ? { name: match[2], text: match[3] } : { name: "", text });
    } else if (["returns", "return", "throws", "deprecated", "defaultValue"].includes(tag)) {
      const labels = {
        returns: "Returns",
        return: "Returns",
        throws: "Throws",
        deprecated: "Deprecated",
        defaultValue: "Default",
      };
      const label = labels[tag];
      out.push(`\n\n**${label}:** ${text}`);
    } else {
      out.push(`\n\n**${tag}:** ${text}`);
    }
  }
  if (params.length) {
    out.unshift(
      `\n\n**Parameters**\n\n${params.map(({ name, text }) => `- ${name ? mdCode(name) : "Parameter"}${text ? ` — ${text}` : ""}`).join("\n")}`,
    );
  }
  return out.join("");
}

function renderDoc(doc, symbolRoutes = new Map()) {
  if (docIsEmpty(doc)) return "";
  const description = doc.description.replace(
    /\{@link\s+([^}|]+)(?:\|([^}]+))?\}/g,
    (_match, symbol, label) => {
      const name = symbol.trim();
      const rawTitle = label?.trim() ?? name;
      const title =
        rawTitle.startsWith("`") && rawTitle.endsWith("`") ? rawTitle.slice(1, -1) : rawTitle;
      const route = symbolRoutes.get(name);
      return route ? `[${mdCode(title)}](${route})` : mdCode(title);
    },
  );
  return `${description}${renderTags(doc, symbolRoutes)}`.trim();
}

function pageHeader(kind, source, modulePath, moduleLink) {
  const module =
    modulePath && moduleLink ? `<a href="${moduleLink}">${htmlText(modulePath)}</a>` : "";
  return `<div class="api-meta api-symbol"><span class="api-kind">${kind}</span>${module}<span>Source: ${mdCode(source)}</span></div>`;
}

function symbolPage(symbol, modulePath, moduleLink, sourcePath, symbolRoutes) {
  const parts = [
    `<!-- Generated by scripts/build-api-docs.mjs. Do not edit by hand. -->`,
    "",
    `# <span class="api-item-title">${htmlText(symbol.name)}</span>`,
    "",
  ];
  parts.push("```ts", ...symbol.signatures, "```", "");
  parts.push(pageHeader(symbol.kind, sourcePath, modulePath, moduleLink), "");
  const description = renderDoc(symbol.doc, symbolRoutes);
  if (description) parts.push(description, "");
  if (symbol.members?.length) {
    const methods = symbol.members.filter((member) => member.memberKind === "method");
    const fields = symbol.members.filter((member) => member.memberKind === "field");
    for (const [group, title] of [
      [fields, symbol.kind === "interface" ? "Properties" : "Fields"],
      [methods, "Methods"],
    ]) {
      if (!group.length) continue;
      parts.push(`## ${title}`, "");
      for (const member of group) {
        parts.push(
          `### <span class="api-member-title">${htmlText(member.name)}</span>`,
          "",
          "\x60\x60\x60ts",
          member.signature,
          "\x60\x60\x60",
          "",
        );
        const detail = renderDoc(member.doc, symbolRoutes);
        if (detail) parts.push(detail, "");
      }
    }
  }
  return `${parts.join("\n").trim()}\n`;
}

function modulePage(entry, moduleName, sourcePath, symbols, symbolRoutes) {
  const title = entry.modules[moduleName] ?? moduleName;
  const parts = [
    `<!-- Generated by scripts/build-api-docs.mjs. Do not edit by hand. -->`,
    "",
    `# ${title}`,
    "",
    pageHeader("Module", sourcePath, entry.modules[moduleName] ?? moduleName, null),
    "",
  ];
  for (const kind of KIND_ORDER) {
    const group = symbols
      .filter((symbol) => symbol.kind === kind)
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!group.length) continue;
    const hasPage = hasSymbolPage;
    parts.push(`## ${KIND_TITLE[kind]}`, "", "| Name | Summary |", "| --- | --- |");
    for (const symbol of group) {
      const summary = tableCell(renderDoc(symbol.doc, symbolRoutes).split(/\n\s*\n/)[0] ?? "");
      const route = `/reference/${entry.name}/${moduleName}/${symbol.name}`;
      const name = hasPage(symbol) ? `[${mdCode(symbol.name)}](${route})` : mdCode(symbol.name);
      const anchor = `<span id="${htmlText(symbol.name.toLowerCase())}"></span>`;
      parts.push(`| ${anchor}${name} | ${summary} |`);
    }
    parts.push("");
  }
  return `${parts.join("\n").trim()}\n`;
}

function renderReferenceIndex(entries) {
  const parts = [
    `<!-- Generated by scripts/build-api-docs.mjs. Do not edit by hand. -->`,
    "",
    "# API reference",
    "",
    "Browse the public API by package and module. Types with their own page explain the concepts they represent; smaller aliases and constants are listed with their module.",
  ];
  for (const entry of entries) {
    parts.push("", `## ${entry.title}`, "", "| Module | API items |", "| --- | --- |");
    for (const module of entry.modules) {
      parts.push(`| [${module.title}](${module.link}) | ${module.count} |`);
    }
  }
  return `${parts.join("\n")}\n`;
}

function findBrokenReferenceLinks(outputs) {
  const routes = new Set(
    [...outputs.keys()]
      .filter((path) => path.startsWith(REFERENCE_DIR) && path.endsWith(".md"))
      .map((path) => `/reference/${relative(REFERENCE_DIR, path).replace(/\.md$/, "")}`),
  );
  routes.add("/reference/");
  const broken = [];
  for (const [path, content] of outputs) {
    if (!path.endsWith(".md")) continue;
    for (const [, target] of content.matchAll(/\]\((\/reference\/[^)#]+)(?:#[^)]+)?\)/g)) {
      if (!routes.has(target) && !routes.has(`${target}/index`)) {
        broken.push(`${relative(ROOT, path)} -> ${target}`);
      }
    }
  }
  return broken;
}

function generate() {
  const outputs = new Map();
  const manifest = {};
  const index = [];
  const packageModels = [];

  for (const entry of ENTRY_POINTS) {
    const modules = [];
    const undocumented = [];
    for (const file of collectModuleFiles(entry)) {
      const moduleName = relative(dirname(resolve(ROOT, entry.source)), file)
        .replace(/\.tsx?$/, "")
        .split("\\")
        .join("/");
      const { symbols: extracted, undocumented: missing } = extractSymbols(file);
      const symbols = extracted;
      undocumented.push(...missing.map((name) => `${entry.name}/${moduleName}: ${name}`));
      const sourcePath = relative(ROOT, file).split("\\").join("/");
      modules.push({ entry, moduleName, symbols, sourcePath });
    }
    if (undocumented.length) {
      console.error(
        `Missing JSDoc for public exports:\n${undocumented.map((name) => `  - ${name}`).join("\n")}`,
      );
      process.exitCode = 1;
    }
    packageModels.push({ entry, modules });
  }

  const symbolRoutes = new Map();
  const symbolCounts = new Map();
  for (const { entry, modules } of packageModels) {
    for (const { moduleName, symbols } of modules) {
      for (const symbol of symbols) {
        symbolCounts.set(symbol.name, (symbolCounts.get(symbol.name) ?? 0) + 1);
        const page = hasSymbolPage(symbol);
        symbolRoutes.set(
          symbol.name,
          page
            ? `/reference/${entry.name}/${moduleName}/${symbol.name}`
            : `/reference/${entry.name}/${moduleName}#${symbol.name.toLowerCase()}`,
        );
      }
    }
  }
  for (const [name, count] of symbolCounts) if (count > 1) symbolRoutes.delete(name);

  // Qualified member links such as `Presentation.entityVisuals` navigate to
  // the member heading on the owning symbol page.
  for (const { entry, modules } of packageModels) {
    for (const { moduleName, symbols } of modules) {
      for (const symbol of symbols) {
        if (!hasSymbolPage(symbol)) continue;
        for (const member of symbol.members ?? []) {
          symbolRoutes.set(
            `${symbol.name}.${member.name}`,
            `/reference/${entry.name}/${moduleName}/${symbol.name}#${member.name.toLowerCase()}`,
          );
        }
      }
    }
  }

  for (const { entry, modules: moduleModels } of packageModels) {
    const modules = [];
    const sidebarItems = [];
    for (const { moduleName, symbols, sourcePath } of moduleModels) {
      const moduleLink = `/reference/${entry.name}/${moduleName}`;
      outputs.set(
        join(REFERENCE_DIR, entry.name, `${moduleName}.md`),
        modulePage(entry, moduleName, sourcePath, symbols, symbolRoutes),
      );
      const moduleIndex = {
        title: entry.modules[moduleName] ?? moduleName,
        link: moduleLink,
        source: sourcePath,
        count: symbols.length,
        symbols: [],
        pages: [],
      };
      const symbolSidebar = [];
      for (const symbol of [...symbols].sort((a, b) => a.name.localeCompare(b.name))) {
        const symbolLink = `${moduleLink}/${symbol.name}`;
        const page = hasSymbolPage(symbol);
        if (page) {
          outputs.set(
            join(REFERENCE_DIR, entry.name, moduleName, `${symbol.name}.md`),
            symbolPage(symbol, moduleName, moduleLink, sourcePath, symbolRoutes),
          );
        }
        moduleIndex.symbols.push({
          name: symbol.name,
          link: page ? symbolLink : `${moduleLink}#${symbol.name.toLowerCase()}`,
          page,
        });
        const kind = symbol.kind === "type" ? "type" : symbol.kind;
        const category = symbol.kind === "variable" ? "variable" : kind;
        let group = symbolSidebar.find((item) => item.kind === category);
        if (!group) {
          group = { kind: category, text: KIND_TITLE[category], items: [] };
          symbolSidebar.push(group);
        }
        group.items.push({
          text: `<code>${htmlText(symbol.name)}</code>`,
          link: page ? symbolLink : `${moduleLink}#${symbol.name.toLowerCase()}`,
        });
      }
      for (const group of symbolSidebar) {
        group.items.sort((a, b) => a.text.localeCompare(b.text));
      }
      symbolSidebar.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
      for (const symbol of symbols.filter(hasSymbolPage)) {
        const symbolLink = `${moduleLink}/${symbol.name}`;
        const memberGroups = [
          ["field", symbol.kind === "interface" ? "Properties" : "Fields"],
          ["method", "Methods"],
        ]
          .map(([kind, text]) => ({
            text,
            items: (symbol.members ?? [])
              .filter((member) => member.memberKind === kind)
              .map((member) => ({
                text: `<code>${htmlText(member.name)}</code>`,
                link: `${symbolLink}#${member.name.toLowerCase()}`,
              })),
          }))
          .filter((group) => group.items.length > 0);
        moduleIndex.pages.push({
          link: symbolLink,
          members: memberGroups,
        });
      }
      modules.push(moduleIndex);
      sidebarItems.push({
        text: moduleIndex.title,
        link: moduleLink,
        items: symbolSidebar.map(({ text, items }) => ({ text, items })),
        pages: moduleIndex.pages,
      });
    }
    manifest[entry.name] = { title: entry.title, items: sidebarItems };
    index.push({ title: entry.title, modules });
  }
  outputs.set(join(REFERENCE_DIR, "index.md"), renderReferenceIndex(index));
  outputs.set(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  const brokenLinks = findBrokenReferenceLinks(outputs);
  if (brokenLinks.length) {
    console.error(
      `Broken API reference links:\n${brokenLinks.map((link) => `  - ${link}`).join("\n")}`,
    );
    process.exitCode = 1;
  }
  return outputs;
}

function existingMarkdown(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...existingMarkdown(path));
    else if (name.endsWith(".md")) out.push(path);
  }
  return out;
}

function check(outputs) {
  const problems = [];
  for (const [path, content] of outputs) {
    if (!existsSync(path)) problems.push(`missing ${relative(ROOT, path)}`);
    else if (readFileSync(path, "utf8") !== content)
      problems.push(`out of date ${relative(ROOT, path)}`);
  }
  for (const path of existingMarkdown(REFERENCE_DIR))
    if (!outputs.has(path)) problems.push(`stale ${relative(ROOT, path)}`);
  if (problems.length) {
    console.error(
      "API reference is out of date. Run `npm run docs:api`.\n" +
        problems.map((problem) => `  - ${problem}`).join("\n"),
    );
    process.exitCode = 1;
  } else console.log(`API reference is up to date (${outputs.size} files).`);
}

function write(outputs) {
  if (existsSync(REFERENCE_DIR)) rmSync(REFERENCE_DIR, { recursive: true, force: true });
  for (const [path, content] of outputs) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  for (const path of existingMarkdown(REFERENCE_DIR)) {
    if (!outputs.has(path)) rmSync(path);
  }
  console.log(`Generated API reference (${outputs.size} files).`);
}

const outputs = generate();
if (CHECK) check(outputs);
else write(outputs);
