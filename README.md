# Metrofacts

Compare the school districts around a city: test scores, home values, monthly costs, new homes and more, on one map. It covers Pennsylvania, Ohio, West Virginia, New Jersey and Wisconsin.

It's a static website, built from public data by a pipeline that runs ahead of time. There's no server. It describes how places are today; no score is a forecast.

## Running it

Needs Node 24 or later, the `unzip` command, and a free [Census API key](https://api.census.gov/data/key_signup.html) in `CENSUS_API_KEY`.

```sh
npm install
npm run pipeline     # download sources and build data/out/
npm run dev          # open the site locally
npm test
npm run build        # typecheck and write the static site to dist/
```

The first run downloads about 1 GB. Ohio's school files can't be fetched automatically: the pipeline stops and says which files to save, and where. To build without Ohio, take it out of `states` in `config.json`, which also holds the cities to search around, and how each view is scored.

To add a data source, see "Adding a source" in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## License

Copyright (C) 2026 ryanromanov. Licensed under the [GNU Affero General Public License, version 3](LICENSE) only: if you run a modified version as a website or service, you must offer its users your source code. The link in the site's footer is `sourceCode` in `config.json`; point it at your version. Set `address` there to where your site lives, for the picture on shared links.

The license covers the code. The data isn't included here and stays under each publisher's own terms; see [docs/data-sources.md](docs/data-sources.md).

Bug reports and ideas are welcome, but outside code isn't being accepted.
