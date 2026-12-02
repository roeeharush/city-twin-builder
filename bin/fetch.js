#!/usr/bin/env node
// Pulls a city's public data and saves a snapshot the build and the viewer read.
// Usage: node bin/fetch.js [city-id]   (default: beer-sheva)

import { mkdir, writeFile } from "node:fs/promises";
import { ingestCity } from "../src/ingest.js";

const cityId = process.argv[2] ?? "beer-sheva";
const { default: city } = await import(`../cities/${cityId}.js`);

const snapshot = await ingestCity(city, { log: (line) => console.log(line) });
const dir = new URL(`../data/${cityId}/`, import.meta.url);
await mkdir(dir, { recursive: true });
await writeFile(new URL("snapshot.json", dir), JSON.stringify(snapshot));

const failed = snapshot.report.filter((r) => !r.ok).length;
console.log(`\n${snapshot.entities.length} entities from ${snapshot.report.length - failed}/${snapshot.report.length} sources -> data/${cityId}/snapshot.json`);
