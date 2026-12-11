// ui-grill-with-docs sheet generator: validates a round's card JSON and writes the offline HTML.
// Usage: sheet.ts generate <round.json> <sheet.html>
// Exit codes: 0 written, 1 invalid input or arguments, 3 rejected SVG (2 is reserved for a missing TeX tool in tikz-to-svg.ts).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export class Rejected extends Error {
  constructor(
    message: string,
    readonly code: 1 | 3,
  ) {
    super(message);
  }
}
const reject = (message: string): never => {
  throw new Rejected(message, 1);
};
const rejectSvg = (message: string): never => {
  throw new Rejected(`svg: ${message}`, 3);
};

const ELEMENTS = new Set(
  "svg g defs symbol use path rect circle ellipse line polyline polygon text tspan title desc clipPath mask marker linearGradient radialGradient stop".split(
    " ",
  ),
);
const ATTRIBUTES = new Set(
  `id class d x y x1 y1 x2 y2 cx cy r rx ry width height points transform viewBox preserveAspectRatio xmlns xmlns:xlink version
  fill fill-opacity fill-rule clip-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset stroke-opacity opacity
  font-family font-size font-weight font-style text-anchor dominant-baseline letter-spacing dx dy rotate textLength
  clip-path mask marker-start marker-mid marker-end markerWidth markerHeight markerUnits refX refY orient
  overflow gradientUnits gradientTransform offset stop-color stop-opacity clipPathUnits maskUnits aria-label role href xlink:href`.split(
    /\s+/,
  ),
);
const TAG = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[^\s"'<>\/=]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
const ATTRIBUTE = /\s+([^\s"'<>\/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITY = /&(amp|lt|gt|quot|apos);/g;

// Allows only static drawing markup. Everything else is rejected, not sanitized.
export function validateSvg(svg: string): void {
  let rest = svg.replace(/^﻿/, "").trimStart();
  const declaration = rest.match(/^<\?xml\s[^?<>]*\?>/);
  if (declaration) rest = rest.slice(declaration[0].length);
  if (/<!DOCTYPE|<!ENTITY/i.test(rest))
    rejectSvg("DOCTYPE and ENTITY declarations are not allowed");
  if (/<\?/.test(rest)) rejectSvg("processing instructions are not allowed");
  if (/<!\[CDATA\[/.test(rest)) rejectSvg("CDATA is not allowed");
  rest = rest.replace(/<!--[\s\S]*?-->/g, "");
  const stack: string[] = [];
  let roots = 0;
  let position = 0;
  while (position < rest.length) {
    if (rest[position] !== "<") {
      const end = rest.indexOf("<", position);
      const text = rest.slice(position, end === -1 ? rest.length : end);
      if (text.replace(ENTITY, "").includes("&"))
        rejectSvg("character references other than & < > \" ' are not allowed (&)");
      if (stack.length === 0 && text.trim()) rejectSvg("malformed: text outside the root element");
      position = end === -1 ? rest.length : end;
      continue;
    }
    TAG.lastIndex = position;
    const match = TAG.exec(rest);
    if (!match) rejectSvg("malformed markup");
    const [whole, closing, name, attributes, selfClosing] = match!;
    position += whole.length;
    if (!ELEMENTS.has(name!)) rejectSvg(`element <${name}> is not allowed`);
    if (closing) {
      if (stack.pop() !== name) rejectSvg("malformed: mismatched closing tag");
      continue;
    }
    if (stack.length === 0) {
      roots += 1;
      if (roots > 1) rejectSvg("malformed: more than one root element");
      if (name !== "svg") rejectSvg("the root element must be <svg>");
    }
    for (const [, key, double, single] of attributes!.matchAll(ATTRIBUTE)) {
      if (!ATTRIBUTES.has(key!)) rejectSvg(`attribute ${key} is not allowed`);
      const raw = double ?? single ?? "";
      if (raw.replace(ENTITY, "").includes("&"))
        rejectSvg(`attribute ${key} has a character reference (&)`);
      const value = raw.replace(ENTITY, "");
      if (key === "href" || key === "xlink:href") {
        if (!/^#[\w.:-]+$/.test(value))
          rejectSvg(`${key} may only point at the same document (#id)`);
      }
      for (const use of value.matchAll(/url\(([^)]*)\)/gi))
        if (!/^\s*#[\w.:-]+\s*$/.test(use[1]!))
          rejectSvg(`url() may only point at the same document (#id)`);
      if (/javascript:|vbscript:|data:|@import|expression\(/i.test(value))
        rejectSvg(`attribute ${key} has a script-like value`);
    }
    if (!selfClosing) stack.push(name!);
  }
  if (stack.length) rejectSvg("malformed: unclosed element");
  if (roots !== 1) rejectSvg("the root element must be <svg>");
}

const ID = /^\w[\w.:-]*$/;
const blank = (value: unknown) => typeof value !== "string" || value.trim() === "";
const MOCKUP_ELEMENTS = new Set(
  "div span p ul ol li figure figcaption strong em small b i br hr h3 h4 h5 section header footer nav table thead tbody tr th td a".split(
    " ",
  ),
);
const MOCKUP_ATTRIBUTES = new Set(
  "class aria-label role title lang colspan rowspan href".split(" "),
);
const MOCKUP_TAG =
  /<(\/?)([A-Za-z][A-Za-z0-9]*)((?:\s+[A-Za-z-]+(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'))?)*)\s*(\/?)>/y;
const MOCKUP_ATTRIBUTE = /\s+([A-Za-z-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;

// Static HTML only: every tag is tokenized strictly and checked against an allowlist; anything
// the tokenizer cannot match (comments, "<svg/onload=...>", unquoted attributes) is rejected.
function mockupProblem(html: string): string | null {
  let position = html.indexOf("<");
  while (position !== -1) {
    MOCKUP_TAG.lastIndex = position;
    const match = MOCKUP_TAG.exec(html);
    if (!match) return "markup the checker cannot parse";
    const [whole, closing, name, attributes] = match;
    if (!MOCKUP_ELEMENTS.has(name!.toLowerCase())) return `element <${name}> is not allowed`;
    if (closing && attributes) return "a closing tag has attributes";
    for (const [, key, double, single] of attributes!.matchAll(MOCKUP_ATTRIBUTE)) {
      if (!MOCKUP_ATTRIBUTES.has(key!.toLowerCase())) return `attribute ${key} is not allowed`;
      if (key!.toLowerCase() === "href" && !/^#[\w.:-]+$/.test(double ?? single ?? ""))
        return "href may only point at the same document (#id)";
    }
    position = html.indexOf("<", position + whole.length);
  }
  return null;
}

type Choice = { id: string; label: string; consequence?: string; recommended?: boolean };
type Question = {
  id: string;
  title: string;
  prompt: string;
  type: "single" | "multiple" | "text";
  context: string[];
  recommendation: string;
  choices: Choice[];
  figure?: { svg?: string; caption: string; digest?: string };
  mockup?: string;
};
type Round = { sessionId: string; roundId: string; title: string; questions: Question[] };

export function validateRound(input: unknown): Round {
  const round = input as Round;
  if (!round || typeof round !== "object") reject("round must be an object");
  for (const key of ["sessionId", "roundId", "title"] as const)
    if (blank(round[key])) reject(`${key} must be a non-empty string`);
  if (!Array.isArray(round.questions) || round.questions.length === 0)
    reject("questions must be a non-empty array");
  const seen = new Set<string>();
  for (const [index, q] of round.questions.entries()) {
    const where = `question ${q?.id ?? index + 1}`;
    if (typeof q?.id !== "string" || !ID.test(q.id)) reject(`${where}: id must match ${ID}`);
    if (seen.has(q.id)) reject(`${where}: duplicate question id`);
    seen.add(q.id);
    for (const key of ["title", "prompt", "recommendation"] as const)
      if (blank(q[key])) reject(`${where}: ${key} must be a non-empty string`);
    if (!["single", "multiple", "text"].includes(q.type))
      reject(`${where}: type must be single, multiple, or text`);
    if (!Array.isArray(q.context) || q.context.length === 0 || q.context.some(blank))
      reject(`${where}: context must be a non-empty list of non-blank paragraphs`);
    if (!Array.isArray(q.choices)) reject(`${where}: choices must be an array`);
    if (q.type === "text" ? q.choices.length > 0 : q.choices.length === 0)
      reject(
        `${where}: ${q.type === "text" ? "a text question must have no choices" : "choices must not be empty"}`,
      );
    const choiceIds = new Set<string>();
    for (const choice of q.choices) {
      if (typeof choice?.id !== "string" || !ID.test(choice.id) || choiceIds.has(choice.id))
        reject(`${where}: choice id must be unique and match ${ID}`);
      choiceIds.add(choice.id);
      if (blank(choice.label)) reject(`${where}: choice ${choice.id} needs a label`);
      if (blank(choice.consequence)) reject(`${where}: choice ${choice.id} needs a consequence`);
    }
    if (q.figure !== undefined) {
      if (typeof q.figure?.svg !== "string") reject(`${where}: figure.svg must be a string`);
      if (blank(q.figure.caption)) reject(`${where}: figure.caption must be a non-empty string`);
    }
    if (q.mockup !== undefined) {
      const problem =
        typeof q.mockup === "string" ? mockupProblem(q.mockup) : "mockup must be a string";
      if (problem)
        reject(`${where}: mockup must be static HTML from the allowed elements (${problem})`);
    }
  }
  return round;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function renderSheet(round: Round, template: string): string {
  const templates: string[] = [];
  const questions = round.questions.map((q) => {
    const { figure, mockup, ...card } = q;
    if (mockup !== undefined) templates.push(`<template id="visual-${q.id}">${mockup}</template>`);
    if (!figure) return card;
    validateSvg(figure.svg!);
    const digest = createHash("sha256").update(figure.svg!).digest("hex").slice(0, 12);
    const src = `data:image/svg+xml;base64,${Buffer.from(figure.svg!).toString("base64")}`;
    templates.push(
      `<template id="figure-${q.id}"><figure class="figure"><img alt="${escapeHtml(figure.caption)}" src="${src}"><figcaption>${escapeHtml(figure.caption)}</figcaption></figure></template>`,
    );
    return { ...card, figure: { caption: figure.caption, digest } };
  });
  const data = JSON.stringify({ ...round, questions }).replace(/</g, "\\u003c");
  const block = `<script id="round-data" type="application/json">${data}</script>\n${templates.join("\n")}`;
  if (!template.includes("<!--ROUND-->")) throw new Error("template has no <!--ROUND--> marker");
  return template.replace("<!--ROUND-->", () => block);
}

function main(args: string[]): number {
  if (args.length !== 3 || args[0] !== "generate") {
    console.error("usage: sheet.ts generate <round.json> <sheet.html>");
    return 1;
  }
  try {
    const round = validateRound(JSON.parse(readFileSync(args[1]!, "utf8")));
    const template = readFileSync(join(dirname(import.meta.path), "../assets/round.html"), "utf8");
    // Render fully before writing so a rejected round never leaves a sheet behind.
    writeFileSync(args[2]!, renderSheet(round, template));
    return 0;
  } catch (error) {
    if (error instanceof Rejected) {
      console.error(error.message);
      return error.code;
    }
    console.error(`error: ${(error as Error).message}`);
    return 1;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
