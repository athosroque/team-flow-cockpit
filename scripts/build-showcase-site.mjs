#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");
const SITE_DIR = path.join(REPO_ROOT, "site");
const ASSETS_DIR = path.join(REPO_ROOT, "assets");
const DEFAULT_OUT_DIR = path.join(REPO_ROOT, "dist-site");

const REQUIRED_SITE_FILES = ["index.html", "styles.css", "app.js", "favicon.svg"];
const EXTRA_PUBLIC_ASSETS = ["assets/cover.png"];
const REQUIRED_MEDIA_FILES = [
  "demo-orchestrate.mp4",
  "demo-orchestrate-poster.jpg",
  "demo-pipeline.mp4",
  "demo-pipeline-poster.jpg",
  "demo-drawer-dag-gantt.mp4",
  "demo-drawer-dag-gantt-poster.jpg",
  "demo-handoffs-tasks.mp4",
  "demo-handoffs-tasks-poster.jpg",
  "demo-tokens-cost.mp4",
  "demo-tokens-cost-poster.jpg",
  "demo-focus-mode.mp4",
  "demo-focus-mode-poster.jpg"
];
const TEXT_EXTENSIONS = new Set([".html", ".css", ".js", ".svg", ".json", ".txt", ".xml"]);
const REWRITABLE_EXTENSIONS = new Set([".html", ".css", ".js"]);
const ASSET_REF_PATTERN = "\\.\\.\\/assets\\/([A-Za-z0-9._\\-/]+)";
const MEDIA_REF_PATTERN = "\\.\\/media\\/([A-Za-z0-9._\\-/]+)";
const LOCAL_SITE_REFS = ["./styles.css", "./app.js", "./favicon.svg"];
const BLOCKED_OUT_SEGMENTS = new Set(["site", "assets", "src", "scripts", "templates", "docs", ".git", ".github", ".orca"]);

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function printHelp() {
  console.log(`Team Flow Cockpit - static showcase build

Usage:
  node scripts/build-showcase-site.mjs [options]

Copies site/* plus every public asset referenced by the landing page into a
self-contained bundle ready for GitHub Pages or a subfolder deploy such as
portfolio-sites/team-flow-cockpit/.

Options:
  --out <dir>         Output directory (default: dist-site)
  --base-path <path>  URL prefix for assets and local files (default: /)
                      Example: --base-path /team-flow-cockpit/
  -h, --help          Show this help

Notes:
  - ../assets/ references in site/ are rewritten to ./assets/ (root deploy)
    or to <base-path>/assets/ when --base-path is provided.
  - ./media/ references in site/index.html, site/styles.css and site/app.js are
    kept as-is for root deploys or rewritten to <base-path>/media/ when
    --base-path is provided.
  - Every referenced asset in assets/ must exist. site/media/ must contain the
    six 30 fps MP4 demos and their six poster JPEGs; all of them are copied to
    <output>/media/.
  - Output includes .nojekyll and a local .gitignore so the generated folder can
    live inside the repo without polluting git status.`);
}

function parseArgs(argv) {
  const options = { out: null, basePath: "/", help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
      continue;
    }
    if (arg === "--out" || arg === "--base-path") {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) fail(`Missing value for ${arg}.`);
      if (arg === "--out") options.out = value;
      else options.basePath = value;
      index += 1;
      continue;
    }
    if (arg.startsWith("--out=")) {
      const value = arg.slice("--out=".length);
      if (!value) fail("Missing value for --out.");
      options.out = value;
      continue;
    }
    if (arg.startsWith("--base-path=")) {
      const value = arg.slice("--base-path=".length);
      if (!value) fail("Missing value for --base-path.");
      options.basePath = value;
      continue;
    }
    fail(`Unknown option: ${arg}. Run with --help for usage.`);
  }
  return options;
}

function normalizeBasePath(rawValue) {
  let value = String(rawValue ?? "/").trim();
  if (value === "" || value === "." || value === "./" || value === "/") return "/";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    fail("--base-path must be a path (for example /team-flow-cockpit/), not a full URL.");
  }
  if (/[?#\s]/.test(value)) fail("--base-path must not contain spaces, query strings, or hashes.");
  value = value.replace(/\\/g, "/");
  if (!value.startsWith("/")) value = `/${value}`;
  value = value.replace(/\/{2,}/g, "/");
  const segments = value.split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === "..")) {
    fail("--base-path must not contain '.' or '..' segments.");
  }
  for (const segment of segments) {
    if (!/^[A-Za-z0-9._~-]+$/.test(segment)) {
      fail(`--base-path contains unsupported characters in segment "${segment}".`);
    }
  }
  if (segments.length === 0) return "/";
  return `/${segments.join("/")}/`;
}

function resolveOutDir(rawOut) {
  if (!rawOut) return DEFAULT_OUT_DIR;
  const resolved = path.resolve(process.cwd(), rawOut);
  if (resolved === REPO_ROOT) fail("--out must not be the repository root.");
  const rootFromOut = path.relative(resolved, REPO_ROOT);
  if (!rootFromOut.startsWith("..") && !path.isAbsolute(rootFromOut)) {
    fail("--out must not be an ancestor of the repository root.");
  }
  const outFromRoot = path.relative(REPO_ROOT, resolved);
  if (outFromRoot && !outFromRoot.startsWith("..") && !path.isAbsolute(outFromRoot)) {
    const firstSegment = outFromRoot.split(path.sep)[0];
    if (BLOCKED_OUT_SEGMENTS.has(firstSegment)) {
      fail(`--out must not point inside ${firstSegment}/.`);
    }
  }
  return resolved;
}

function toPosix(relativePath) {
  return relativePath.split(path.sep).join("/");
}

function listFiles(directory, baseDirectory = directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFiles(fullPath, baseDirectory));
    } else if (entry.isFile()) {
      files.push(toPosix(path.relative(baseDirectory, fullPath)));
    }
  }
  return files.sort();
}

function collectAssetReferences(siteFiles) {
  const references = new Map();
  for (const relativeFile of siteFiles) {
    if (!REWRITABLE_EXTENSIONS.has(path.extname(relativeFile).toLowerCase())) continue;
    const source = fs.readFileSync(path.join(SITE_DIR, relativeFile), "utf8");
    const matcher = new RegExp(ASSET_REF_PATTERN, "g");
    let match;
    while ((match = matcher.exec(source)) !== null) {
      const rawPath = match[1].replace(/\/+/g, "/");
      const assetRel = `assets/${rawPath}`;
      const resolved = path.resolve(REPO_ROOT, assetRel);
      const assetsRoot = ASSETS_DIR + path.sep;
      if (!resolved.startsWith(assetsRoot)) {
        fail(`Asset reference escapes assets/: ../${assetRel} in site/${relativeFile}.`);
      }
      if (!references.has(assetRel)) references.set(assetRel, new Set());
      references.get(assetRel).add(relativeFile);
    }
  }
  for (const extraAsset of EXTRA_PUBLIC_ASSETS) {
    if (!references.has(extraAsset)) references.set(extraAsset, new Set(["index.html (social preview)"]));
  }
  return references;
}

function validateAssets(references) {
  const present = [];
  const missing = [];
  for (const assetRel of [...references.keys()].sort()) {
    const absolutePath = path.join(REPO_ROOT, assetRel);
    let isFile = false;
    try {
      isFile = fs.statSync(absolutePath).isFile();
    } catch (error) {
      isFile = false;
    }
    if (isFile) {
      present.push(assetRel);
    } else {
      missing.push({ assetRel, sources: [...references.get(assetRel)].sort() });
    }
  }
  return { present, missing };
}

function validateRequiredMedia() {
  const mediaDir = path.join(SITE_DIR, "media");
  const missing = [];
  for (const file of REQUIRED_MEDIA_FILES) {
    const fullPath = path.join(mediaDir, file);
    let isFile = false;
    try {
      isFile = fs.statSync(fullPath).isFile();
    } catch (error) {
      isFile = false;
    }
    if (!isFile) missing.push(`site/media/${file}`);
  }
  if (missing.length > 0) {
    fail(`Missing required demo media: ${missing.join(", ")}.`);
  }
  return REQUIRED_MEDIA_FILES;
}

function validateMediaReferences(siteFiles) {
  const references = new Map();
  const mediaRoot = path.join(SITE_DIR, "media") + path.sep;
  for (const relativeFile of siteFiles) {
    if (!REWRITABLE_EXTENSIONS.has(path.extname(relativeFile).toLowerCase())) continue;
    const source = fs.readFileSync(path.join(SITE_DIR, relativeFile), "utf8");
    const matcher = new RegExp(MEDIA_REF_PATTERN, "g");
    let match;
    while ((match = matcher.exec(source)) !== null) {
      const mediaRel = `media/${match[1].replace(/\/+/g, "/")}`;
      const resolved = path.resolve(SITE_DIR, mediaRel);
      if (!resolved.startsWith(mediaRoot)) {
        fail(`Media reference escapes site/media/: ./${mediaRel} in site/${relativeFile}.`);
      }
      if (!references.has(mediaRel)) references.set(mediaRel, new Set());
      references.get(mediaRel).add(relativeFile);
    }
  }
  const missing = [];
  for (const mediaRel of [...references.keys()].sort()) {
    let isFile = false;
    try {
      isFile = fs.statSync(path.join(SITE_DIR, mediaRel)).isFile();
    } catch (error) {
      isFile = false;
    }
    if (!isFile) missing.push({ mediaRel, sources: [...references.get(mediaRel)].sort() });
  }
  if (missing.length > 0) {
    console.error("Error: missing referenced media file(s) in site/media/:");
    for (const item of missing) {
      console.error(`  - ${item.mediaRel} (referenced by ${item.sources.map((source) => `site/${source}`).join(", ")})`);
    }
    process.exit(1);
  }
  return [...references.keys()].sort();
}

function rewriteContent(source, basePath) {
  const assetPrefix = basePath === "/" ? "./assets/" : `${basePath}assets/`;
  const assetMatcher = new RegExp(ASSET_REF_PATTERN, "g");
  let output = source.replace(assetMatcher, (match, assetPath) => `${assetPrefix}${assetPath}`);
  if (basePath !== "/") {
    const mediaMatcher = new RegExp(MEDIA_REF_PATTERN, "g");
    output = output.replace(mediaMatcher, (match, mediaPath) => `${basePath}media/${mediaPath}`);
    for (const localRef of LOCAL_SITE_REFS) {
      const target = basePath + localRef.slice(2);
      output = output.split(localRef).join(target);
    }
  }
  return output;
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function displayPath(target) {
  const relative = path.relative(process.cwd(), target);
  if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) {
    return `${toPosix(relative)}/`;
  }
  return `${toPosix(target)}/`;
}

function build(options) {
  if (!fs.existsSync(SITE_DIR) || !fs.statSync(SITE_DIR).isDirectory()) {
    fail("site/ directory not found. Run this script from the repository.");
  }
  if (!fs.existsSync(ASSETS_DIR) || !fs.statSync(ASSETS_DIR).isDirectory()) {
    fail("assets/ directory not found. Run this script from the repository.");
  }

  const missingSiteFiles = REQUIRED_SITE_FILES.filter(
    (file) => !fs.existsSync(path.join(SITE_DIR, file)) || !fs.statSync(path.join(SITE_DIR, file)).isFile()
  );
  if (missingSiteFiles.length > 0) {
    fail(`Missing required site file(s): ${missingSiteFiles.map((file) => `site/${file}`).join(", ")}.`);
  }

  const outDir = resolveOutDir(options.out);
  const basePath = normalizeBasePath(options.basePath);
  const mediaFiles = validateRequiredMedia();
  const siteFiles = listFiles(SITE_DIR);
  const references = collectAssetReferences(siteFiles);
  const mediaReferences = validateMediaReferences(siteFiles);
  const { present, missing } = validateAssets(references);

  if (missing.length > 0) {
    console.error("Error: missing referenced asset(s) in assets/:");
    for (const item of missing) {
      console.error(`  - ${item.assetRel} (referenced by ${item.sources.map((source) => `site/${source}`).join(", ")})`);
    }
    console.error("Add the missing file(s) or remove the reference before building.");
    process.exit(1);
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  let siteBytes = 0;
  let siteFilesWritten = 0;
  for (const relativeFile of siteFiles) {
    const sourcePath = path.join(SITE_DIR, relativeFile);
    const destinationPath = path.join(outDir, relativeFile);
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    const extension = path.extname(relativeFile).toLowerCase();
    if (TEXT_EXTENSIONS.has(extension)) {
      const source = fs.readFileSync(sourcePath, "utf8");
      const output = REWRITABLE_EXTENSIONS.has(extension) ? rewriteContent(source, basePath) : source;
      fs.writeFileSync(destinationPath, output, "utf8");
      siteBytes += Buffer.byteLength(output, "utf8");
    } else {
      fs.copyFileSync(sourcePath, destinationPath);
      siteBytes += fs.statSync(destinationPath).size;
    }
    siteFilesWritten += 1;
  }

  let assetBytes = 0;
  for (const assetRel of present) {
    const sourcePath = path.join(REPO_ROOT, assetRel);
    const destinationPath = path.join(outDir, assetRel);
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    fs.copyFileSync(sourcePath, destinationPath);
    assetBytes += fs.statSync(destinationPath).size;
  }

  fs.writeFileSync(path.join(outDir, ".nojekyll"), "", "utf8");
  fs.writeFileSync(path.join(outDir, ".gitignore"), "*\n", "utf8");

  console.log("Team Flow Cockpit — static showcase build");
  console.log(`  source: site/ (${siteFiles.length} files)`);
  console.log(`  output: ${displayPath(outDir)}`);
  console.log(`  base path: ${basePath}`);
  console.log(`  site files: ${siteFilesWritten} (${formatBytes(siteBytes)})`);
  console.log(`  media copied: ${mediaFiles.length} files in media/ (${mediaReferences.length} referenced by the landing page)`);
  for (const mediaRel of mediaFiles) {
    console.log(`    + media/${mediaRel} (${formatBytes(fs.statSync(path.join(outDir, "media", mediaRel)).size)})`);
  }
  console.log(`  assets copied: ${present.length} (${formatBytes(assetBytes)})`);
  for (const assetRel of present) {
    console.log(`    + ${assetRel} (${formatBytes(fs.statSync(path.join(outDir, assetRel)).size)})`);
  }
  console.log(`  total: ${siteFilesWritten + present.length + 2} files, ${formatBytes(siteBytes + assetBytes)}`);
  if (basePath !== "/") {
    console.log(`  note: canonical and Open Graph URLs keep the public project address; only local file URLs use ${basePath}.`);
  }
  console.log("Done.");
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  printHelp();
} else {
  build(options);
}
