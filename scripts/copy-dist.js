#!/usr/bin/env node
// Copy .dist files if they dont already exist

import fs from "node:fs/promises";
import { constants } from "fs";

const files = [
  "macros_custom.dist.html",
  "public/js/search/config.dist.json"
];

(async function() {
  for (const src of files) {
    const dest = src.replace(".dist.", ".");
    try {
      await fs.copyFile(src, dest, constants.COPYFILE_EXCL);
      console.log(`${dest} was successfully created`);
    } catch (error) {
      if (error.code === "EEXIST") {
        console.log(`${dest} was not overwritten`);
        continue;
      }
      throw error;
    }
  }
})();
