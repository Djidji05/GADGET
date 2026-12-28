/**
 * Baseline idempotent performance & integrity indexes for Panyem PostgreSQL.
 */
export const name = '001_baseline_indexes';

export async function up(sequelize) {
  const statements = [
    `CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders (user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_orders_store_status ON orders (store_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_orders_payment_group ON orders (payment_group_id)`,
    `CREATE INDEX IF NOT EXISTS idx_products_store_status ON products ("storeId", status)`,
    `CREATE INDEX IF NOT EXISTS idx_products_category_status ON products (category_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_visits_created_at ON visits (created_at DESC)`
  ];

  for (const sql of statements) {
    try {
      await sequelize.query(sql);
    } catch (err) {
      console.warn(`[Migration ${name}] Skipped statement (${err.message})`);
    }
  }
}
