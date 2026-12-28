/**
 * Missing FK, filter & payment-idempotency indexes for Panyem PostgreSQL.
 */
export const name = '002_missing_indexes';

export async function up(sequelize) {
  const statements = [
    `CREATE INDEX IF NOT EXISTS idx_products_store_status_v2 ON products ("storeId", status)`,
    `CREATE INDEX IF NOT EXISTS idx_products_brand_id ON products (brand_id)`,
    `CREATE INDEX IF NOT EXISTS idx_orders_transaction_id ON orders (transaction_id)`,
    `CREATE INDEX IF NOT EXISTS idx_orders_payment_token ON orders (payment_token)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_order_payments_paid_unique ON order_payments (order_id, transaction_id) WHERE status = 'paid' AND transaction_id IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS idx_disputes_order_id ON disputes (order_id)`,
    `CREATE INDEX IF NOT EXISTS idx_disputes_user_status ON disputes (user_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_dispute_messages_dispute ON dispute_messages (dispute_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_security_logs_status_sev ON security_logs (status, severity, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_addresses_user_id ON addresses (user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_deposits_store_status ON deposits ("storeId", status)`,
    `CREATE INDEX IF NOT EXISTS idx_qr_payments_store_status ON qr_payments (store_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_referrals_ambassador ON referrals (ambassador_id)`,
    `CREATE INDEX IF NOT EXISTS idx_store_followers_store ON store_followers (store_id)`
  ];

  for (const sql of statements) {
    try {
      await sequelize.query(sql);
    } catch (err) {
      console.warn(`[Migration ${name}] Skipped statement (${err.message})`);
    }
  }
}
