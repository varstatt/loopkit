#!/usr/bin/env node
// Tarball smoke test: build, pack, install the tarball into an empty ESM
// project and use it the way a consumer does, in plain Node (no DOM, no
// bundler). Exits non-zero when any check fails.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const win = process.platform === "win32";
const npm = win ? "npm.cmd" : "npm";
const tsc = join(root, "node_modules", ".bin", win ? "tsc.cmd" : "tsc");

const tmp = mkdtempSync(join(tmpdir(), "loopkit-smoke-"));
const packDir = join(tmp, "pack");
const consumer = join(tmp, "consumer");

let failed = 0;

function run(cmd, args, cwd) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    shell: win,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

// Runs one check and prints a PASS or FAIL line. Returns true on PASS.
function check(name, fn) {
  try {
    fn();
    console.log(`PASS  ${name}`);
    return true;
  } catch (err) {
    failed++;
    const text = String(err.stderr || err.stdout || err.message || err);
    const lines = text.trim().split("\n").filter(Boolean);
    const errors = lines.filter((line) => /error/i.test(line));
    console.log(`FAIL  ${name}`);
    for (const line of (errors.length > 0 ? errors : lines).slice(0, 2)) {
      console.log(`      ${line.slice(0, 200)}`);
    }
    return false;
  }
}

function write(file, text) {
  writeFileSync(join(consumer, file), text);
}

const API = [
  "createAnimation",
  "renderToString",
  "lerpColor",
  "parseHex",
  "rgbToHex",
];

// Shared by the static and dynamic checks: every export is a function and the
// small pure ones return what the docs promise.
const assertApi = `
for (const name of ${JSON.stringify(API)}) {
  if (typeof api[name] !== "function") {
    throw new Error("export " + name + " is " + typeof api[name]);
  }
}
if (api.parseHex("#34d399").join() !== "52,211,153") throw new Error("parseHex");
if (api.rgbToHex([52, 211, 153]) !== "#34d399") throw new Error("rgbToHex");
if (api.lerpColor("#000000", "#ffffff", 0.5) !== "rgb(128,128,128)") {
  throw new Error("lerpColor");
}
`;

// A small schema in the shape of the README quick start, one of each element.
const schema = `{
  width: 460,
  height: 280,
  background: "#0c1222",
  stagger: 0.35,
  trigger: "hover",
  hold: 2,
  elements: [
    { type: "rect", style: { x: 97, y: 200, width: 55, height: 0, fill: "#06b6d4", opacity: 0 },
      animate: { height: [0, 120], y: [200, 80], opacity: [0, 0.5], sequence: 0, duration: 0.8, easing: "ease-out" } },
    { type: "circle", style: { cx: 230, cy: 140, r: 40, fill: "#06b6d4", opacity: 0.2 } },
    { type: "text", content: "$2.4k", style: { x: 124, y: 72, fontSize: 11, color: "#06b6d4", textAnchor: "middle", opacity: 0 },
      animate: { opacity: [0, 0.5], sequence: 0, duration: 0.4 } },
    { type: "badge", content: "1", style: { x: 60, y: 60, r: 14, bg: "#222", color: "#fff" },
      animate: { scale: [0, 1], sequence: 1, duration: 0.4 } },
  ],
}`;

try {
  mkdirSync(packDir);
  mkdirSync(consumer);

  let tarball = "";

  const built = check("build", () => {
    // Fresh dist, so a stale build cannot hide a broken one.
    rmSync(join(root, "dist"), { recursive: true, force: true });
    run(npm, ["run", "build"], root);
  });

  const packed =
    built &&
    check("npm pack", () => {
      const out = run(
        npm,
        ["pack", "--json", "--ignore-scripts", "--pack-destination", packDir],
        root,
      );
      tarball = join(packDir, JSON.parse(out)[0].filename);
    });

  const installed =
    packed &&
    check("install tarball into an empty type:module project", () => {
      write(
        "package.json",
        JSON.stringify({
          name: "smoke-consumer",
          private: true,
          type: "module",
        }),
      );
      run(
        npm,
        ["install", tarball, "--ignore-scripts", "--no-audit", "--no-fund"],
        consumer,
      );
    });

  if (installed) {
    // (a) static ESM import of the public API, in plain Node.
    write("static.mjs", `import * as api from "loopkit";\n${assertApi}`);
    check("static ESM import of the public API", () => {
      run(process.execPath, ["static.mjs"], consumer);
    });

    // (b) renderToString with no DOM available.
    write(
      "render.mjs",
      `import { renderToString } from "loopkit";
if (typeof document !== "undefined" || typeof window !== "undefined") {
  throw new Error("a DOM is present, this check must run without one");
}
const svg = renderToString(${schema});
if (typeof svg !== "string") throw new Error("not a string: " + typeof svg);
if (!svg.startsWith("<svg")) throw new Error("does not start with <svg: " + svg.slice(0, 40));
if (!svg.endsWith("</svg>")) throw new Error("does not end with </svg>");
for (const tag of ["<rect", "<circle", "<text"]) {
  if (!svg.includes(tag)) throw new Error("missing " + tag);
}
`,
    );
    check("renderToString returns <svg markup without a DOM", () => {
      run(process.execPath, ["render.mjs"], consumer);
    });

    // (c) dynamic import().
    write("dynamic.mjs", `const api = await import("loopkit");\n${assertApi}`);
    check("dynamic import()", () => {
      run(process.execPath, ["dynamic.mjs"], consumer);
    });

    // A tiny TypeScript consumer against the installed .d.ts, under both
    // resolution modes, with the repo's own tsc.
    write(
      "consumer.ts",
      `import {
  createAnimation,
  lerpColor,
  parseHex,
  renderToString,
  rgbToHex,
} from "loopkit";
import type {
  AnimationInstance,
  AnimationSchema,
  SchemaElement,
} from "loopkit";

const schema: AnimationSchema = ${schema};
const first: SchemaElement = schema.elements[0];
const svg: string = renderToString(schema);
const rgb: [number, number, number] = parseHex("#34d399");
const hex: string = rgbToHex(rgb);
const mixed: string = lerpColor("#000000", "#ffffff", 0.5);
const make: (c: HTMLElement, s: AnimationSchema) => AnimationInstance =
  createAnimation;
export { first, hex, make, mixed, svg };
`,
    );
    const modes = {
      nodenext: { module: "nodenext", moduleResolution: "nodenext" },
      bundler: { module: "esnext", moduleResolution: "bundler" },
    };
    for (const [mode, options] of Object.entries(modes)) {
      write(
        `tsconfig.${mode}.json`,
        JSON.stringify({
          compilerOptions: {
            ...options,
            target: "es2020",
            lib: ["es2020", "dom"],
            strict: true,
            noEmit: true,
            skipLibCheck: false,
          },
          files: ["consumer.ts"],
        }),
      );
      check(`type-check consumer (moduleResolution ${mode})`, () => {
        run(tsc, ["-p", `tsconfig.${mode}.json`], consumer);
      });
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failed > 0) {
  console.log(`\nsmoke test FAILED (${failed} failing)`);
  process.exit(1);
}
console.log("\nsmoke test passed");
