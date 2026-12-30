import fs from "fs";
import path from "path";
import yaml from "js-yaml";
import { parseDeck, type Deck } from "./schema/deck.js";

export function loadDeckFile(filePath: string): Deck {
  const raw = fs.readFileSync(filePath, "utf8");
  const ext = path.extname(filePath).toLowerCase();
  let data: unknown;
  if (ext === ".yaml" || ext === ".yml") {
    data = yaml.load(raw);
  } else {
    data = JSON.parse(raw) as unknown;
  }
  return parseDeck(data);
}