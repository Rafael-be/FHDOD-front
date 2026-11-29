import { existsSync, readdirSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import ts from "typescript";

const root = resolve("src");
const errors = [];
if (existsSync(resolve(root, "modules"))) {
  errors.push("src/modules must not be recreated; put functional domains in src/features.");
}

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = resolve(directory, entry.name);
    return entry.isDirectory() ? walk(file) : entry.isFile() ? [file] : [];
  });
}

const files = walk(root);
const codeFiles = files.filter((file) => /\.(?:ts|tsx)$/.test(file));
const codeSet = new Set(codeFiles);
const seenNames = new Map();
for (const file of files) {
  const name = relative(root, file).toLowerCase();
  const previous = seenNames.get(name);
  if (previous && previous !== file) errors.push(`Case-insensitive collision: ${relative(root, previous)} and ${relative(root, file)}`);
  seenNames.set(name, file);
}

const imports = new Map();
for (const file of codeFiles) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const dependencies = [];
  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      if (specifier.startsWith(".")) {
        const base = resolve(file, "..", specifier);
        const target = [base, `${base}.ts`, `${base}.tsx`, resolve(base, "index.ts"), resolve(base, "index.tsx")].find((candidate) => codeSet.has(candidate));
        if (!target && !files.includes(base)) errors.push(`Unresolved local import: ${relative(root, file)} -> ${specifier}`);
        if (target) {
          dependencies.push(target);
          if (file.startsWith(`${root}${sep}components${sep}`) && target.startsWith(`${root}${sep}features${sep}`)) {
            errors.push(`Shared component depends on a feature: ${relative(root, file)} -> ${relative(root, target)}`);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  imports.set(file, dependencies);
}

const visiting = new Set();
const visited = new Set();
const stack = [];
function checkCycles(file) {
  if (visiting.has(file)) {
    errors.push(`Import cycle: ${[...stack.slice(stack.indexOf(file)), file].map((part) => relative(root, part)).join(" -> ")}`);
    return;
  }
  if (visited.has(file)) return;
  visiting.add(file);
  stack.push(file);
  for (const dependency of imports.get(file) ?? []) checkCycles(dependency);
  stack.pop();
  visiting.delete(file);
  visited.add(file);
}
for (const file of codeFiles) checkCycles(file);

if (errors.length) {
  for (const error of errors) console.error(error);
  process.exitCode = 1;
} else {
  console.log(`Architecture check passed (${codeFiles.length} TypeScript files).`);
}
