// const FlexSearch = globalThis.FlexSearch;

export default {
  fetch: false,
  source: {
    url: "?page=get_searchdata"
  },
  layers: [
    {
      name: "main",
      flexsearchConfig: {
        tokenize: "strict",
        document: {
          id: "id",
          index: ["title", "altertitle", "subtitle", "authors", "keywords"]
        }
      }
    }
  ]
};
