import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { deckSchema } from "../dist/schema/deck.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "schema");
fs.mkdirSync(outDir, { recursive: true });

const jsonSchema = zodToJsonSchema(deckSchema, {
  name: "Deck",
  $refStrategy: "none",
});

const doc = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://github.com/Blackthroatedbluedan/live-deck/schema/deck.schema.json",
  ...jsonSchema,
};

fs.writeFileSync(path.join(outDir, "deck.schema.json"), JSON.stringify(doc, null, 2) + "\n");
console.log("Wrote schema/deck.schema.json");