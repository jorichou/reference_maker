import { writeFile, mkdir } from "node:fs/promises";
await mkdir("public/styles", { recursive: true });
const repos = ["styles", "locales"];
const commits = {};
for (const repo of repos) {
  const res = await fetch(
    `https://api.github.com/repos/citation-style-language/${repo}/commits?per_page=1`,
  );
  if (!res.ok) throw Error(`GitHub ${res.status}`);
  commits[repo] = (await res.json())[0].sha;
}
const files = {
  harvard: "harvard-cite-them-right",
  vancouver: "nlm-citation-sequence",
  sist02: "sist02",
  apa: "apa",
  ieee: "ieee",
  mla: "modern-language-association",
  chicago: "chicago-notes-bibliography",
};
for (const [id, name] of Object.entries(files)) {
  const res = await fetch(
    `https://raw.githubusercontent.com/citation-style-language/styles/${commits.styles}/${name}.csl`,
  );
  if (!res.ok) throw Error(`${name}: ${res.status}`);
  await writeFile(`public/styles/${id}.csl`, await res.text());
}
for (const lang of ["ja-JP", "en-US"]) {
  const res = await fetch(
    `https://raw.githubusercontent.com/citation-style-language/locales/${commits.locales}/locales-${lang}.xml`,
  );
  if (!res.ok) throw Error(`${lang}: ${res.status}`);
  await writeFile(`public/styles/${lang}.xml`, await res.text());
}
await writeFile(
  "public/styles/provenance.json",
  JSON.stringify(
    {
      retrievedAt: new Date().toISOString(),
      commits,
      files,
      source: "https://github.com/citation-style-language",
      license: "CC BY-SA 3.0 for styles; see upstream for locale license",
    },
    null,
    2,
  ),
);
