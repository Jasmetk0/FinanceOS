import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import yaml from "js-yaml";

const scriptPattern = /\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/;
const codePattern = /\.(?:[cm]?js|jsx|[cm]?ts|tsx|py|ps1|cmd)$/;
const textPattern = /\.(?:json|ya?ml|css|md|txt|svg)$/;
const extensions = ["", ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".d.ts", ".d.mts",
  "/index.ts", "/index.tsx", "/index.mjs", "/index.js"];

function resolveLocalImport(from, specifier, paths) {
  const relative = specifier.startsWith("@/")
    ? specifier.slice(2)
    : path.posix.join(path.posix.dirname(from), specifier);
  const base = path.posix.normalize(relative);
  const candidates = extensions.map((extension) => base + extension);
  if (/\.jsx?$/.test(base)) candidates.push(base.replace(/\.js$/, ".ts"), base.replace(/\.jsx$/, ".tsx"));
  if (/\.mjs$/.test(base)) candidates.push(base.replace(/\.mjs$/, ".mts"));
  if (/\.cjs$/.test(base)) candidates.push(base.replace(/\.cjs$/, ".cts"));
  return candidates.find((candidate) => paths.has(candidate)) ?? null;
}

/** Syntax and literal import checks cover every supplied script, including tests.
 * This is a structural check; passing it is not behavioral test coverage. */
export function inspectSources(files) {
  const paths = new Set(files.map((file) => file.path));
  const errors = [];
  const imports = [];
  let parsedScripts = 0;
  let dynamicImports = 0;
  for (const file of files) {
    if (!scriptPattern.test(file.path)) continue;
    parsedScripts++;
    const kind = /\.tsx$/.test(file.path) ? ts.ScriptKind.TSX
      : /\.jsx$/.test(file.path) ? ts.ScriptKind.JSX
      : /\.[cm]?js$/.test(file.path) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
    const source = ts.createSourceFile(file.path, file.content, ts.ScriptTarget.Latest, true, kind);
    for (const diagnostic of source.parseDiagnostics) {
      const location = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
      errors.push({ file: file.path, line: location.line + 1, code: "syntax",
        message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n") });
    }
    function visit(node) {
      let argument;
      let dynamic = false;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) argument = node.moduleSpecifier;
      else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) argument = node.moduleReference.expression;
      else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) argument = node.argument.literal;
      else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
        argument = node.arguments[0];
        dynamic = true;
      }
      if (argument) {
        if (ts.isStringLiteralLike(argument)) {
          const specifier = argument.text;
          if (specifier.startsWith(".") || specifier.startsWith("@/")) {
            const target = resolveLocalImport(file.path, specifier, paths);
            const location = source.getLineAndCharacterOfPosition(argument.getStart(source));
            imports.push({ file: file.path, line: location.line + 1, specifier, target });
            if (!target) errors.push({ file: file.path, line: location.line + 1, code: "missing-local-import",
              message: "Unresolved local import: " + specifier });
          }
        } else if (dynamic) dynamicImports++;
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return { parsedScripts, literalLocalImports: imports.length, dynamicImports, errors, imports };
}

/** Parse configuration and fixtures without executing custom YAML types.
 * GitHub evaluates workflow semantics; this checks every tracked YAML file,
 * including workflows that do not run on the current pull request. */
export function inspectDataFiles(files) {
  const errors = [];
  let parsedJson = 0, parsedYaml = 0;
  for (const file of files) {
    if (/\.json$/.test(file.path)) {
      parsedJson++;
      try {
        if (path.posix.basename(file.path) === "tsconfig.json") {
          const parsed = ts.parseConfigFileTextToJson(file.path, file.content);
          if (parsed.error) throw Error(ts.flattenDiagnosticMessageText(parsed.error.messageText, "\n"));
        } else JSON.parse(file.content);
      } catch (error) {
        errors.push({ file: file.path, code: "json-syntax", message: String(error.message) });
      }
    } else if (/\.ya?ml$/.test(file.path)) {
      parsedYaml++;
      try { yaml.load(file.content, { schema: yaml.JSON_SCHEMA }); }
      catch (error) {
        errors.push({ file: file.path, line: error.mark ? error.mark.line + 1 : undefined,
          code: "yaml-syntax", message: String(error.reason ?? error.message) });
      }
    }
  }
  return { parsedJson, parsedYaml, errors };
}

export function auditRepository(root) {
  const paths = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 })
    .split("\0").filter(Boolean).sort();
  const sources = [];
  const files = paths.map((name) => {
    const bytes = readFileSync(path.join(root, name));
    const code = codePattern.test(name);
    const text = code || textPattern.test(name) || name === ".gitignore";
    const content = text ? bytes.toString("utf8") : null;
    sources.push({ path: name, content: content ?? "" });
    return { path: name, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"),
      kind: code ? "code" : text ? "text" : "binary",
      lines: content === null ? null : content.length === 0 ? 0 : content.split("\n").length - Number(content.endsWith("\n")) };
  });
  const result = inspectSources(sources);
  const data = inspectDataFiles(sources);
  const byDirectory = {};
  for (const file of files) {
    const directory = file.path.includes("/") ? file.path.split("/")[0] : "(root)";
    byDirectory[directory] ??= { files: 0, codeFiles: 0, codeLines: 0, bytes: 0 };
    const group = byDirectory[directory];
    group.files++;
    group.bytes += file.bytes;
    if (file.kind === "code") { group.codeFiles++; group.codeLines += file.lines; }
  }
  return {
    schema: "financeos-source-audit-v1",
    revision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
    trackedFiles: files.length,
    codeFiles: files.filter((file) => file.kind === "code").length,
    codeLines: files.filter((file) => file.kind === "code").reduce((total, file) => total + file.lines, 0),
    byDirectory, ...result, parsedJson: data.parsedJson, parsedYaml: data.parsedYaml,
    errors: [...result.errors, ...data.errors], files,
    limitations: [
      "Every tracked file is inventoried; this is not a claim that every line has received manual review.",
      "Syntax and literal local imports are checked for JS/TS. JSON and every YAML workflow are parsed; workflow execution semantics are not proved by YAML parsing.",
      "Python and PowerShell parsing and runtime regressions are separate CI steps.",
      "Computed module paths are counted, not resolved. External dependencies are checked by installation, build and dependency audit.",
      "This report contains source metadata only, never application profiles or financial data.",
    ],
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const report = auditRepository(root);
  const output = path.join(root, "source-audit-evidence", "inventory.json");
  mkdirSync(path.dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ revision: report.revision, trackedFiles: report.trackedFiles, codeFiles: report.codeFiles,
    codeLines: report.codeLines, parsedScripts: report.parsedScripts, literalLocalImports: report.literalLocalImports,
    dynamicImports: report.dynamicImports, parsedJson: report.parsedJson, parsedYaml: report.parsedYaml, errors: report.errors }, null, 2));
  if (report.errors.length) process.exitCode = 1;
}
