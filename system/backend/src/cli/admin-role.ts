import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { setAdminRole } from "../modules/admin/role.js";

const [identifier, flag, ...extra] = process.argv.slice(2);
if (!identifier || extra.length || (flag !== undefined && flag !== "--revoke")) {
  console.error("Usage: admin <email or username> [--revoke]");
  process.exit(1);
}

const db = createPool(loadConfig().DATABASE_URL);
const username = await setAdminRole(db, identifier, flag !== "--revoke");
await db.end();
if (!username) {
  console.error(`No account matches ${identifier}`);
  process.exit(1);
}
console.log(`${username} is ${flag ? "no longer" : "now"} an administrator`);
