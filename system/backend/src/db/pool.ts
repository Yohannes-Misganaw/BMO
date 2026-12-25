import pg from "pg";

export type Db = pg.Pool;
export type DbClient = pg.PoolClient;
export type Queryable = Pick<pg.Pool, "query">;

export function createPool(connectionString: string): Db {
  return survivingLostConnections(new pg.Pool({ connectionString, max: 10 }));
}

export function createLockPool(db: Db): Db {
  return survivingLostConnections(new pg.Pool({ ...db.options, max: 5, allowExitOnIdle: true }));
}

function survivingLostConnections(pool: Db): Db {
  return pool.on("error", (error) => console.error("Lost an idle database connection", error.message));
}

export async function withTransaction<T>(db: Db, work: (client: DbClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
