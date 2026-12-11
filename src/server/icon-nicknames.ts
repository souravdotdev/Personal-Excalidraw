/**
 * What people type → names icons actually have. A nickname is searched for as
 * well as its expansions, so it never hides a literal match. Keys are lower case
 * without spaces or punctuation.
 */
export const NICKNAMES: Record<string, string[]> = {
  k8s: ["kubernetes"],
  kube: ["kubernetes"],
  postgres: ["postgresql"],
  psql: ["postgresql"],
  pg: ["postgresql"],
  mongo: ["mongodb"],
  js: ["javascript"],
  ts: ["typescript"],
  py: ["python"],
  rb: ["ruby"],
  golang: ["go"],
  cpp: ["c plusplus", "cplusplus"],
  csharp: ["c sharp"],
  node: ["nodejs"],
  next: ["nextjs"],
  vuejs: ["vue"],
  reactjs: ["react"],
  tf: ["terraform"],
  es: ["elasticsearch"],
  elastic: ["elasticsearch"],
  rabbit: ["rabbitmq"],
  gh: ["github"],
  gha: ["github actions"],
  vscode: ["visual studio code"],
  amazonwebservices: ["aws"],
  aws: ["amazon web services"],
  gcp: ["google cloud"],
  gke: ["google kubernetes engine"],
  gce: ["compute engine"],
  gcs: ["cloud storage"],
  gcf: ["cloud functions"],
  bq: ["bigquery"],
};
