// The name written under an icon: "postgresql" becomes "PostgreSQL".

/** Brands whose spelling can't be guessed from the slug, keyed by the slug with its dashes taken out. */
const BRANDS: Record<string, string> = {
  postgresql: "PostgreSQL", postgres: "PostgreSQL", mysql: "MySQL", mariadb: "MariaDB", mongodb: "MongoDB",
  sqlite: "SQLite", mssql: "SQL Server", dynamodb: "DynamoDB", cockroachdb: "CockroachDB", couchdb: "CouchDB",
  influxdb: "InfluxDB", clickhouse: "ClickHouse", elasticsearch: "Elasticsearch", opensearch: "OpenSearch",
  redis: "Redis", memcached: "Memcached", cassandra: "Cassandra", neo4j: "Neo4j", snowflake: "Snowflake",
  nodejs: "Node.js", nextjs: "Next.js", nuxtjs: "Nuxt", vuejs: "Vue.js", expressjs: "Express", nestjs: "NestJS",
  angularjs: "AngularJS", reactjs: "React", react: "React", reactnative: "React Native", svelte: "Svelte",
  javascript: "JavaScript", typescript: "TypeScript", python: "Python", golang: "Go", go: "Go", rust: "Rust",
  java: "Java", kotlin: "Kotlin", swift: "Swift", csharp: "C#", cplusplus: "C++", dotnet: "NET", php: "PHP",
  ruby: "Ruby", rails: "Rails", django: "Django", flask: "Flask", fastapi: "FastAPI", spring: "Spring",
  graphql: "GraphQL", grpc: "gRPC", openapi: "OpenAPI", oauth: "OAuth", jwt: "JWT", webassembly: "WebAssembly",
  github: "GitHub", githubactions: "GitHub Actions", gitlab: "GitLab", bitbucket: "Bitbucket", git: "Git",
  docker: "Docker", kubernetes: "Kubernetes", k8s: "Kubernetes", helm: "Helm", terraform: "Terraform",
  ansible: "Ansible", jenkins: "Jenkins", circleci: "CircleCI", argocd: "Argo CD", nginx: "NGINX",
  apache: "Apache", rabbitmq: "RabbitMQ", kafka: "Kafka", nats: "NATS", grafana: "Grafana",
  prometheus: "Prometheus", datadog: "Datadog", sentry: "Sentry", newrelic: "New Relic", opentelemetry: "OpenTelemetry",
  elastic: "Elastic", kibana: "Kibana", logstash: "Logstash", linux: "Linux", ubuntu: "Ubuntu", debian: "Debian",
  redhat: "Red Hat", macos: "macOS", ios: "iOS", android: "Android", windows: "Windows", apple: "Apple",
  google: "Google", googlecloud: "Google Cloud", microsoft: "Microsoft", azure: "Azure", aws: "AWS",
  amazonaws: "AWS", digitalocean: "DigitalOcean", cloudflare: "Cloudflare", vercel: "Vercel", netlify: "Netlify",
  heroku: "Heroku", firebase: "Firebase", supabase: "Supabase", stripe: "Stripe", twilio: "Twilio",
  slack: "Slack", discord: "Discord", notion: "Notion", figma: "Figma", jira: "Jira", confluence: "Confluence",
  vscode: "VS Code", visualstudiocode: "VS Code", intellij: "IntelliJ", webpack: "Webpack", vite: "Vite",
  babel: "Babel", eslint: "ESLint", prettier: "Prettier", jest: "Jest", vitest: "Vitest", cypress: "Cypress",
  playwright: "Playwright", npm: "npm", yarn: "Yarn", pnpm: "pnpm", tailwindcss: "Tailwind CSS", tailwind: "Tailwind CSS",
  bootstrap: "Bootstrap", sass: "Sass", html5: "HTML5", css3: "CSS3", openai: "OpenAI", anthropic: "Anthropic",
  tensorflow: "TensorFlow", pytorch: "PyTorch", jupyter: "Jupyter", pandas: "pandas", numpy: "NumPy",
  oracle: "Oracle", sap: "SAP", ibm: "IBM", vmware: "VMware", openstack: "OpenStack", wordpress: "WordPress",
  youtube: "YouTube", linkedin: "LinkedIn", paypal: "PayPal", ebay: "eBay", iphone: "iPhone", ipad: "iPad",
};

/** Words that are written in capitals. */
const ACRONYMS = new Set([
  "aws", "gcp", "api", "apis", "sql", "db", "iam", "vpc", "cdn", "dns", "vm", "vms", "ai", "ml", "sdk", "cli",
  "ui", "ux", "ec2", "s3", "sns", "sqs", "rds", "ecs", "eks", "ecr", "kms", "waf", "sso", "ssl", "tls", "http",
  "https", "json", "xml", "css", "html", "php", "jwt", "ci", "cd", "gpu", "cpu", "ssd", "hdd", "nat", "vpn",
  "ldap", "saml", "ssh", "ftp", "sftp", "smtp", "tcp", "udp", "ip", "url", "ide", "os", "iot", "ar", "vr", "sre",
  "etl", "orm", "gke", "gce", "gcs", "bq", "lb", "alb", "nlb", "elb", "acm", "efs", "ebs", "emr", "mq", "dms",
  "cdk", "sam", "ses", "rest", "grpc", "mqtt", "amqp", "nfs", "smb", "raid", "ocr", "tpu", "bi", "crm", "erp",
]);

/** Words that only say which version of a logo it is, not what it is. */
const VARIANTS = new Set([
  "icon", "icons", "logo", "logos", "wordmark", "logotype", "plain", "original", "line", "text", "alt", "dark",
  "light", "mono", "colored", "color", "filled", "default", "symbol", "badge", "square", "round", "2020", "2021",
]);

const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/**
 * The name to write under an icon, from its id ("logos:nodejs-icon" gives
 * "Node.js"). Anything it doesn't know is spelt out a word at a time.
 */
export function displayName(id: string): string {
  const slug = id.slice(id.indexOf(":") + 1).toLowerCase();
  let words = slug.split(/[-_\s.]+/).filter(Boolean);
  // Not for symbols: "file-text" is a file with text in it, not a version of "file".
  while (!id.startsWith("tabler:") && words.length > 1 && VARIANTS.has(words[words.length - 1])) {
    words = words.slice(0, -1);
  }

  const whole = BRANDS[words.join("")];
  if (whole) return whole;

  return words
    .map((word) => BRANDS[word] ?? (ACRONYMS.has(word) ? word.toUpperCase() : capitalised(word)))
    .join(" ");
}
