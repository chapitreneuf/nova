// const FlexSearch = globalThis.FlexSearch;

export default {
  fetch: "./tpl/public/index/",
  source: {
    url: "?page=get_searchdata&fulltext=1",
    split: 100
  },
  layers: [
    {
      name: "minimal",
      flexsearchConfig: {
        tokenize: "forward",
        document: {
          id: "id",
          index: ["title", "altertitle", "subtitle", "authors"]
        }
      }
    },
    {
      name: "metadata",
      flexsearchConfig: {
        tokenize: "strict",
        document: {
          id: "id",
          index: ["keywords", "abstract", "introduction", "notice",
            {
              field: "isbn",
              encode: str => [str.replace(/-/g, "")]
            }
          ]
        }
      }
    },
    {
      name: "fulltext",
      flexsearchConfig: {
        tokenize: "strict",
        document: {
          id: "id",
          index: ["text", "appendix", "notes", "addenda"]
        }
      }
    }
  ]
};
