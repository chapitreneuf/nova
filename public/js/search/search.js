const { FlexSearch, lastupd } = window;
const hiddenClassname = "d-none";

const lodelUser = $("body").data("user");
const paginate = $("#search-results").data("paginate");
const params = new URLSearchParams(document.location.search);
const clearCacheParam = params.get("clearcache");

const indexes = new Map();
const state = {
  pendingSearches: 0,
  searchIteration: 0,
  pendingRendering: 0,
  pages: 0
};
let allDocuments = []; // only used with client generated indexes
let results;

class ResultsSet {
  constructor(fields) {
    this.fields = fields;
    this.entries = []; // { id, order }
    this.visibleIds = [];
  }

  add({ field, id }) {
    const order = this.fields.indexOf(field);
    let entry = this.get(id);
    if (entry) {
      entry.order = Math.min(entry.order, order);
    } else {
      entry = Object.assign({ id, order, isVisible: false });
      this.entries.push(entry);
    }
    return this;
  }

  sort() {
    this.entries.sort((a, b) => a.order - b.order);
    return this;
  }

  get(id) {
    return this.entries.find(entry => entry.id === id);
  }

  pick(number, setVisible = false) {
    this.sort();
    const results = this.entries.filter(e => !this.visibleIds.includes(e.id)).slice(0, number);
    this.visibleIds.push(...results.map(entry => entry.id));
    return results;
  }

  clear() {
    this.entries = [];
    this.visibleIds = [];
  }

  get length() {
    return this.entries.length;
  }
}

// Fetch and store in cache until site content changes
async function fetchAndCache(url) {
  const options = { method: "GET" };
  let token;
  if (lodelUser && clearCacheParam == "test") {
    options.cache = "no-store";
    token = Date.now();
  } else if (lodelUser && clearCacheParam && lastupd) {
    options.cache = "no-cache";
    token = lastupd;
  } else if (lastupd) {
    options.cache = "force-cache";
    token = lastupd;
  }
  if (token) {
    const separator = url.includes("?") ? "&" : "?";
    url = `${url}${separator}token=${token}`;
  }
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`Could not load ${url}: ${response.status} `);
  return response;
}

// Return an index created from the provided layer
async function loadIndex(indexDirURL, layer, indexList) {
  // Find index files list
  if (!indexList[layer.name]) throw new Error(`Index ${layer.name} is not referenced in indexlist.json`);
  const filesNames = indexList[layer.name];

  // Create index
  const index = new FlexSearch.Document(layer.flexsearchConfig);

  // Import files
  for (const fileName of filesNames) {
    const response = await fetchAndCache(indexDirURL + fileName);
    const [ , assetName ] = fileName.split("-");
    const data = await response.text();
    try {
      await index.import(assetName, data);
    } catch (err) {
      console.error("Could not load index:", assetName, data);
    }
  }
  return index;
}

// Search in loaded indexes
async function search() {
  const query = $("#main-content input[name='query']").val();
  const iteration = ++state.searchIteration;

  if (!query.trim()) {
    state.pendingSearches = 0;
    renderResults();
    return;
  }

  for (const [name, index] of indexes) {
    const resultsByField = await index.searchAsync(query);
    if (iteration !== state.searchIteration) return;
    for (const { field, result } of resultsByField) {
      for (const id of result) {
        results.add({ field, id });
      }
    }
  }
  state.pendingSearches--;
  if (iteration === state.searchIteration) await renderResults();
}

// Get toc HTML for ids
async function getToc(ids) {
  let url = "?page=get_toc&ids=" + ids.join(",");
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url}: ${response.status}`);
  const html = await response.text();
  return html;
}

// Render results
async function renderResults(queuing = false) {
  if (!queuing && state.pendingRendering++ > 0) return;
  // Do we need to show more results?
  if (state.pages === 0) {
    state.pages = 1;
  }

  const max = state.pages * paginate;
  const number = max - $("#search-results-list li").length;

  const ids = results.pick(number, true).map(e => e.id);

  if (ids.length > 0) {
    toggleSpinner(true);
    const html = await getToc(ids);
    $("#search-results-list").append(html);
    const hasEmptySpace = $(".toc__li").length >= results.length;
    $("#search-more-link").toggleClass(hiddenClassname, hasEmptySpace);
    if (!hasEmptySpace) {
      toggleSpinner(false);
    } else {
      const stillSearching = state.pendingSearches > 0;
      toggleSpinner(stillSearching);
    }
  }

  if (--state.pendingRendering > 0) {
    renderResults(true);
  }
}

function toggleSpinner(flag = true) {
  $(".search-spinner").toggleClass(hiddenClassname, !flag);
}

function clearResults() {
  $("#search-results-list").empty();
  toggleSpinner(false);
  $("#search-more-link").addClass(hiddenClassname);
  $("#search-no-result").addClass(hiddenClassname);
  results.clear();
  state.pages = 0;
}

function showNoResultMessage(check = false) {
  if (check && $("#search-results-list li").length > 0) return;
  toggleSpinner(false);
  $("#search-no-result").removeClass(hiddenClassname);
}

function updatePage($sourceForm) {
  // Update all search inputs
  const $sourceInput = $sourceForm.find("input[name='query']");
  const query = $sourceInput.val();
  $(("input[name='query']")).not($sourceInput).val(query);

  // Update page title
  const newTitle = document.title.replace(/(&quot;|\").*(&quot;|\")/, "\"" + query + "\"");
  document.title = newTitle;

  // Update history
  history.replaceState({ search: query }, "", "?page=search&query=" + query);
}

// Run search according to config
async function run(preset) {
  if (!preset.source || !preset.source.url) {
    throw new Error("preset.source.url is not defined");
  }

  const { layers } = preset;

  const fieldsPriority = Array.prototype.concat.apply([], layers.map(layer => layer.flexsearchConfig.document.index));
  results = new ResultsSet(fieldsPriority);

  if (!preset.fetch) {
    // Browser generated index
    // Create index
    // We only use the fist index in client mode
    const { name, flexsearchConfig } = layers[0];
    const index = new FlexSearch.Document(flexsearchConfig);
    const response = await fetchAndCache(preset.source.url);
    const data = await response.json();
    allDocuments = data;
    data.forEach(item => {
      index.add(item)
    });
    indexes.set(name, index);
    state.pendingSearches = 1;
    await search();
    showNoResultMessage(true);
  } else {
    // Server generated index
    // Get indexlist
    const indexDirURL = (url => url.endsWith("\/") ? url : url + "\/")(window.searchconfig.index.url);
    const listUrl = indexDirURL + "indexlist.json";
    const response = await fetchAndCache(listUrl);
    const indexList = await response.json();

    // Load indexes and rerun search every time a loading is completed
    state.pendingSearches = layers.length;
    await Promise.allSettled(
      layers.map(async layer => {
        try {
          const index = await loadIndex(indexDirURL, layer, indexList);
          indexes.set(layer.name, index);
          console.info("Loaded index: ", layer.name);
          await search();
        } catch (err) {
          console.error(`Index indisponible : ${layer.name}.`, err);
        }
      })
    );
    showNoResultMessage(true);
  }
}

// Main
$(async function() {
  // Lecture des presets
  const { use, fallback } = window.searchconfig.presets;
  const presets = {};
  try {
    const mainPresetModule = await import(`./presets/${use}.js`);
    presets[use] = mainPresetModule.default;
    if (fallback) {
      const fallbackPresetModule = await import(`./presets/${fallback}.js`);
      presets[fallback] = fallbackPresetModule.default;
    }
  } catch (err) {
    console.info(`Erreur de chargement des presets`, err);
  }

  if (!presets[use]) {
    throw new Error(`Could not find search preset '${use}'.`);
  }

  try {
    await run(presets[use]);
  } catch (err) {
    console.error(err);
    // Run fallback preset in case of error (missing built index for instance)
    if (fallback && presets[fallback]) {
      try {
        console.info(`Running preset '${fallback}' as fallback.`)
        await run(presets[fallback]);
      } catch (err) {
        console.error(err);
        showNoResultMessage();
      }
    } else {
      showNoResultMessage();
    }
  }

  // Init submit button
  $(".search-form").on("submit", async function(event) {
    event.preventDefault();
    clearResults();
    updatePage($(this));
    state.pendingSearches = 1;
    toggleSpinner(true);
    await search();
    showNoResultMessage(true);
  });

  // Init more button
  $("#search-more-link").on("click", function() {
    state.pages++;
    renderResults();
  });
});
