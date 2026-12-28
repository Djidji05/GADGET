/**
 * Add selected_options (JSONB: { color, size }) to order_items for variant tracking.
 */
export const name = '003_order_item_options';

export async function up(sequelize) {
  await sequelize.query(`
    ALTER TABLE order_items
    ADD COLUMN IF NOT EXISTS selected_options JSONB DEFAULT NULL
  `);
}
