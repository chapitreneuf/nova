#!/usr/bin/env node
// Build Flexsearch Index

import fs from "node:fs/promises";
import path from "node:path";
import util from "node:util";
import { fileURLToPath } from "node:url";

import FlexSearch from "flexsearch";
import GermanPreset from "flexsearch/lang/de";
import EnglishPreset from "flexsearch/lang/en";
import FrenchPreset from "flexsearch/lang/fr";
FlexSearch.Language = {
  de: GermanPreset,
  en: EnglishPreset,
  fr: FrenchPreset
};
global.FlexSearch = FlexSearch;

async function fetchData(src, limit = 100) {
  // Support de la syntaxe https://user:password@url.com
  const [, protocol,, username, password, rest ] = src.match(/^(https?):\/\/((.+):(.+)@)?(.*)/);
  const url = `${protocol}://${rest}`;

  const auth = Buffer.from(`${username}:${password}`).toString("base64");

  const results = [];
  let offset = 0;

  // On découpe en plusieurs requêtes avec offset
  while (true) {
    const separator = url.includes("?") ? "&" : "?";
    const paginatedUrl = `${url}${separator}offset=${offset}&limit=${limit}`;

    const response = await fetch(paginatedUrl, {
      headers: {
        Authorization: `Basic ${auth}`
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP Error ${paginatedUrl} ${response.status}: ${response.statusText}`);
    }

    try {
      const data = await response.json();
      if (!Array.isArray(data) || data.length === 0) {
        break;
      }
      results.push(...data);
      if (data.length < limit) {
        break;
      }
      offset += limit;
    } catch (err) {
      throw new Error(`JSON Error ${paginatedUrl}`, err);
    }
  }

  return results;
}

// TODO: harmoniser cette structure avec celle du client search.js. Ici l'index est stocké dans l'objet de config "layer", ce n'est pas clair.
function createIndexes(preset) {
  return preset.layers.map(i => {
    return Object.assign({
      document: new FlexSearch.Document(i.flexsearchConfig)
    }, i);
  });
}

function populateIndexes(indexes, data) {
  data.forEach(item => {
    indexes.forEach(index => index.document.add(item));
  });
  return indexes;
}

async function writeIndexes(indexes, dest) {
  const list = {};
  for (const index of indexes) {
    list[index.name] = [];
    await index.document.export(async function(key, data){
      const fileName = index.name + "-" + key;
      await fs.writeFile(path.join(dest, fileName), data, "utf8");
      list[index.name].push(fileName);
    });
  }
  const listData = JSON.stringify(list);
  await fs.writeFile(path.join(dest, "indexlist.json"), listData, "utf8");
}

async function emptyDir(dirPath) {
  for (const file of await fs.readdir(dirPath)) {
    if (file === ".keep" || file === "tmp") continue;
    await fs.unlink(path.join(dirPath, file));
  }
}

async function moveFiles(src, dest) {
  const files = await fs.readdir(src);
  for (const file of files) {
    await fs.rename(
      path.join(src, file),
      path.join(dest, file)
    );
  }
}

async function checkImport(preset, dest) {
  const indexes = createIndexes(preset);
  const listStr = await fs.readFile(path.join(dest, "indexlist.json"));
  const list = JSON.parse(listStr);
  for (const index of indexes) {
    const indexFiles = list[index.name];
    for (const file of indexFiles) {
      const data = await fs.readFile(path.join(dest, file), "utf8");
      const [ , assetName ] = file.split("-");
      await index.document.import(assetName, data);
    }
  }
  console.info(util.inspect(indexes, { depth: 5 }));
}

async function main() {
  // Chrono
  const timeLabel = "Temps écoulé ";
  console.time(timeLabel);

  // Chemins
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const searchDirPath = path.join(__dirname, "../public/js/search/");

  // Lecture de la configuration et des presets
  // Le preset fallback n'est pas géré car il correspond à une recherche dans le client
  const configPath = path.join(__dirname, "../searchconfig.json");
  const configStr = await fs.readFile(configPath);
  const { presets: { use }, index: { path : indexPath } } = JSON.parse(configStr);

  // Options CLI
  const { values, positionals } = util.parseArgs({
    // URL de la source en 1er argument
    allowPositionals: true,
    options: {
      // --dest: chemin du dossier de destination
      dest: { type: "string" },
      // --force: ne pas prendre en compte le lock
      force: { type: "boolean", default: false },
      // --check: test d'import à la fin pour vérifier l'intégrité de l'index généré
      check: { type: "boolean", default: false }
    }
  });

  const siteURL = positionals[0].endsWith("\/") ? positionals[0] : positionals[0] + "\/";
  const sitePath = path.join(__dirname, "../..");
  const lodelPath = path.join(sitePath, "..");
  const siteName = path.basename(sitePath);
  const rawDest = values.dest || indexPath;
  const dest = rawDest
    .replace("$SITEURL", siteURL)
    .replace("$SITEPATH", sitePath)
    .replace("$LODELPATH", lodelPath)
    .replace("$SITENAME", siteName);

  const { force, check } = values;

  console.info(`Source : ${siteURL}`);
  console.info(`Destination : ${dest}`);
  console.info(`Preset : ${use}`);
  if (force || check) {
    const options = ["force", "check"].filter(option => values[option]).join(", ");
    console.info(`Options : ${options}`);
  }

  // Création de dest/tmp/. Ce dossier fait office de lockfile.
  const tmp = path.join(dest, "tmp");
  try {
    await fs.mkdir(tmp, { recursive: true });
  } catch (err) {
    if (!force) {
      if (err.code === "EEXIST") {
        throw new Error("Un autre processus d'indexation est déjà en cours.");
      }
      throw err;
    }
  }

  try {
    // Lecture du preset
    const presetPath = path.join(searchDirPath, `presets/${use}.js`);
    const presetModule = await import("file://" + presetPath);
    const preset = presetModule.default;

    if (!preset.source || !preset.source.url) {
      throw new Error("Erreur : preset.source.url n'est pas défini");
    }

    // Contruction de l'index
    const { url, split } = preset.source;
    const src = new URL(url, siteURL).href;
    console.info(`Construction de l'index à partir de la source : ${src}`);
    const data = await fetchData(src, split);
    const emptyIndexes = createIndexes(preset);
    const indexes = populateIndexes(emptyIndexes, data);
    await writeIndexes(indexes, tmp);

    // Déplacement de dest/tmp vers dest/
    await emptyDir(dest);
    await moveFiles(tmp, dest);

    console.info(`Documents indexés : ${data.length}`);
    console.timeEnd(timeLabel);
  } catch (err) {
    throw err;
  } finally {
    // Libération du lock, même en cas d'erreur
    await fs.rm(tmp, { recursive: true, force: true });
  }

  // FIXME: le paramètre --check ne fonctionne pas quand on lance avec : npm run build-index
  if (check) {
    await checkImport(preset, dest);
  }
}

main();
