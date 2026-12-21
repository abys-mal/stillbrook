# Optional content packages

Data & Storage shows the bundled resources and optional packages independently. Bundled Bible text, the built-in hymnal and the starter image gallery are protected. Supported optional packages in this phase contain original Scripture reference collections or reading plan definitions, localized in English and both Chinese scripts. They rely on the existing Bible translations to display Scripture.

The local catalog at public/packages/catalog.json is actual content served by the production PWA or embedded desktop frontend. It lists Quiet reflection and A week of peace. This local catalog can be tested with no external hosting. Downloaded publisher audio continues to use the existing Audio Bible and Hymnal download controls.

## Package format version 1

The trusted catalog has version and packages. Each entry specifies a stable ID, integer version, category, localized title and description, language, source, license, attribution, compatibility generation, a same-origin payload URL, exact byte length and SHA-256. The two supported categories are collections and plans. The compatibility generation is 1.

A .sbpack file is a UTF-8 JSON object containing schema, id, version and entries. Entries use IDs namespaced by the package and contain chapter and verse references. Plans carry days and localized descriptions. No filesystem paths are interpreted or extracted. The decoder accepts only the listed file type and supported fields, bounds the transfer to 4 MiB and checks byte length, hash, package identity, schema, compatibility and every Bible reference before committing. Unsupported packages are identified in the catalog. A new version replaces an existing package only after verification. Cancellation, truncation, invalid data and quota errors leave the previous version installed.

The installed package store is separate from personal data. A reading-plan enrollment saves its assignments and title so uninstalling the source package keeps those readings and their progress. The starter packs are original reference curation and contain no third-party text or media. Run node tools/prepare-content-packs.mjs to reproduce the catalog and package files.
