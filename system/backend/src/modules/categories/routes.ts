import { Router } from "express";
import { z } from "zod";
import { type Db, withTransaction } from "../../db/pool.js";
import { getAuth } from "../../middleware/auth.js";
import { badRequest, conflict, notFound } from "../../lib/errors.js";
import { parseWith } from "../../lib/validate.js";

type CategoryRow = { category_id: string; name: string; is_default: boolean; task_count: string; created_at: Date };

const nameSchema = z.object({ name: z.string().trim().min(1).max(50) });
const idSchema = z.string().uuid();

function toDto(row: CategoryRow) {
  return {
    id: row.category_id,
    name: row.name,
    isDefault: row.is_default,
    taskCount: Number(row.task_count),
    createdAt: row.created_at.toISOString(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}

export type CategoryDto = ReturnType<typeof toDto>;

export async function listCategories(db: Db, userId: string): Promise<CategoryDto[]> {
  const result = await db.query<CategoryRow>({
    name: "list-categories",
    text: `SELECT c.category_id, c.name, c.is_default, c.created_at, count(t.task_id) AS task_count
           FROM categories c LEFT JOIN tasks t ON t.category_id = c.category_id
           WHERE c.user_id = $1 GROUP BY c.category_id ORDER BY c.is_default DESC, lower(c.name)`,
    values: [userId],
  });
  return result.rows.map(toDto);
}

export function categoryRoutes(db: Db): Router {
  const router = Router();

  const fetchOne = async (userId: string, categoryId: string) => {
    const result = await db.query<CategoryRow>(
      `SELECT c.category_id, c.name, c.is_default, c.created_at, count(t.task_id) AS task_count
       FROM categories c LEFT JOIN tasks t ON t.category_id = c.category_id
       WHERE c.user_id = $1 AND c.category_id = $2 GROUP BY c.category_id`,
      [userId, categoryId],
    );
    if (!result.rows[0]) throw notFound("Category not found");
    return result.rows[0];
  };

  router.get("/", async (_req, res) => {
    res.json({ categories: await listCategories(db, getAuth(res).userId) });
  });

  router.post("/", async (req, res) => {
    const { name } = parseWith(nameSchema, req.body);
    const userId = getAuth(res).userId;
    try {
      const inserted = await db.query<{ category_id: string }>(
        "INSERT INTO categories (user_id, name) VALUES ($1, $2) RETURNING category_id",
        [userId, name],
      );
      res.status(201).json({ category: toDto(await fetchOne(userId, inserted.rows[0]!.category_id)) });
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict("A category with this name already exists");
      throw error;
    }
  });

  router.patch("/:categoryId", async (req, res) => {
    const { name } = parseWith(nameSchema, req.body);
    const categoryId = parseWith(idSchema, req.params.categoryId);
    const userId = getAuth(res).userId;
    const existing = await fetchOne(userId, categoryId);
    if (existing.is_default) throw badRequest("Default categories cannot be renamed");
    try {
      await db.query("UPDATE categories SET name = $3 WHERE user_id = $1 AND category_id = $2", [
        userId,
        categoryId,
        name,
      ]);
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict("A category with this name already exists");
      throw error;
    }
    res.json({ category: toDto(await fetchOne(userId, categoryId)) });
  });

  router.delete("/:categoryId", async (req, res) => {
    const categoryId = parseWith(idSchema, req.params.categoryId);
    const userId = getAuth(res).userId;
    const existing = await fetchOne(userId, categoryId);
    if (existing.is_default) throw badRequest("Default categories cannot be deleted");
    await withTransaction(db, async (tx) => {
      await tx.query(
        `UPDATE tasks SET category_id = (
           SELECT category_id FROM categories WHERE user_id = $1 AND is_default AND name = 'Personal'
         ), updated_at = now()
         WHERE user_id = $1 AND category_id = $2`,
        [userId, categoryId],
      );
      await tx.query("DELETE FROM categories WHERE user_id = $1 AND category_id = $2", [userId, categoryId]);
    });
    res.status(204).end();
  });

  return router;
}
