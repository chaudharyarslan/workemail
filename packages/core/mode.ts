export type Providers = {
  DATABASE_PROVIDER: string;
  EMAIL_PROVIDER: string;
  STORAGE_PROVIDER: string;
};

export function deploymentMode(config: Providers) {
  const { DATABASE_PROVIDER: db, EMAIL_PROVIDER: mail, STORAGE_PROVIDER: storage } = config;
  if (storage !== "r2") throw new Error("R2 is required");
  if (db === "d1" && mail === "cloudflare") return "cloudflare";
  if (db === "postgres" && mail === "stalwart") return "full-server";
  throw new Error("Incompatible database and mail providers");
}
