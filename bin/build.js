#!/usr/bin/env node
// Builds the twin from a saved snapshot and questionnaire answers.
// Usage: node bin/build.js [city-id] [answers.json] [overrides.json]
// Writes data/<city>/twin.json and data/<city>/report.md.

import { readFile, writeFile } from "node:fs/promises";
import { buildTwin } from "../src/twin.js";
import { renderReport } from "../src/report.js";

const [cityId = "beer-sheva", answersPath, overridesPath] = process.argv.slice(2);
const { default: city } = await import(`../cities/${cityId}.js`);
const dir = new URL(`../data/${cityId}/`, import.meta.url);

const readJson = async (path) => (path ? JSON.parse(await readFile(path, "utf8")) : {});
const snapshot = JSON.parse(await readFile(new URL("snapshot.json", dir), "utf8"));
const answers = await readJson(answersPath ?? new URL("answers.json", dir).pathname).catch(() => ({}));
const overrides = await readJson(overridesPath ?? new URL("overrides.json", dir).pathname).catch(() => ({}));

const twin = buildTwin(snapshot, answers, overrides);
await writeFile(new URL("twin.json", dir), JSON.stringify(twin));
await writeFile(new URL("report.md", dir), renderReport(twin, city.name));

const { coverage } = twin;
console.log(`${city.name}: ${coverage.entities} entities, ${twin.links.length} links, ${twin.gaps.length} gaps`);
console.log(`type coverage ${coverage.typesFound}/${coverage.typesExpected}, automatic share ${(coverage.automaticShare * 100).toFixed(1)}%`);
console.log(`-> data/${cityId}/twin.json, data/${cityId}/report.md`);
